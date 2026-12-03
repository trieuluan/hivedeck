use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
};

use anyhow::{Context, Result, anyhow};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, watch};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum EngineStatus {
    Idle,
    Checking,
    Ready {
        executable: String,
        source: String,
    },
    Downloading {
        downloaded_bytes: u64,
        total_bytes: Option<u64>,
    },
    Error {
        message: String,
    },
}

static DOWNLOAD_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn download_lock() -> &'static Mutex<()> {
    DOWNLOAD_LOCK.get_or_init(|| Mutex::new(()))
}

pub fn chrome_for_testing_platform() -> &'static str {
    chrome_for_testing_platform_for(std::env::consts::OS, std::env::consts::ARCH)
}

pub fn chrome_for_testing_platform_for(os: &str, arch: &str) -> &'static str {
    match (os, arch) {
        ("macos", "aarch64") => "mac-arm64",
        ("macos", _) => "mac-x64",
        ("windows", _) => "win64",
        _ => "linux64",
    }
}

pub fn is_headless_shell_binary(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.to_ascii_lowercase().contains("headless-shell"))
}

pub fn locate_system_chromium() -> Option<PathBuf> {
    if let Ok(raw) = std::env::var("HIVEDECK_CHROME_PATH") {
        let trimmed = raw.trim();
        if trimmed == "__NONE__" {
            return None;
        }
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_file() {
                return Some(p);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let mut candidates = vec![
            PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            PathBuf::from("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            PathBuf::from("/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"),
            PathBuf::from("/Applications/Arc.app/Contents/MacOS/Arc"),
            PathBuf::from("/Applications/Chromium.app/Contents/MacOS/Chromium"),
        ];
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join("Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            );
            candidates.push(
                home.join("Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            );
            candidates.push(
                home.join("Applications/Brave Browser.app/Contents/MacOS/Brave Browser"),
            );
            candidates.push(home.join("Applications/Chromium.app/Contents/MacOS/Chromium"));
        }
        for path in candidates {
            if path.is_file() {
                return Some(path);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        let mut bases = Vec::new();
        for key in ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"] {
            if let Ok(val) = std::env::var(key)
                && !val.trim().is_empty()
            {
                bases.push(PathBuf::from(val));
            }
        }
        let rels = [
            "Google\\Chrome\\Application\\chrome.exe",
            "Microsoft\\Edge\\Application\\msedge.exe",
            "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
            "Chromium\\Application\\chrome.exe",
        ];
        for base in bases {
            for rel in rels {
                let candidate = base.join(rel);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    for bin_name in [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
        "msedge",
        "brave-browser",
    ] {
        if let Ok(path) = which::which(bin_name)
            && path.is_file()
        {
            return Some(path);
        }
    }

    None
}

fn browsers_cache_root() -> PathBuf {
    utils::assets::asset_dir()
        .join("browsers")
        .join("chrome-headless-shell")
}

fn find_headless_shell_in_dir(dir: &Path) -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        "chrome-headless-shell.exe"
    } else {
        "chrome-headless-shell"
    };
    let direct = dir.join(exe_name);
    if direct.is_file() {
        return Some(direct);
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return None;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let nested = p.join(exe_name);
            if nested.is_file() {
                return Some(nested);
            }
            if let Ok(sub_entries) = std::fs::read_dir(&p) {
                for sub in sub_entries.flatten() {
                    let sub_p = sub.path();
                    if sub_p.is_dir() {
                        let deep = sub_p.join(exe_name);
                        if deep.is_file() {
                            return Some(deep);
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn cached_headless_shell_path() -> Option<PathBuf> {
    let root = browsers_cache_root();
    find_headless_shell_in_dir(&root)
}

#[derive(Deserialize)]
struct CftKnownGoodResponse {
    channels: CftChannels,
}

#[derive(Deserialize)]
struct CftChannels {
    #[serde(rename = "Stable")]
    stable: CftChannel,
}

#[derive(Deserialize)]
struct CftChannel {
    version: String,
    downloads: CftDownloads,
}

#[derive(Deserialize)]
struct CftDownloads {
    #[serde(rename = "chrome-headless-shell", default)]
    chrome_headless_shell: Vec<CftDownloadAsset>,
}

#[derive(Deserialize)]
struct CftDownloadAsset {
    platform: String,
    url: String,
}

pub async fn ensure_chromium_binary(
    progress_tx: Option<&watch::Sender<EngineStatus>>,
) -> Result<(PathBuf, String)> {
    if let Some(sys) = locate_system_chromium() {
        let label = sys
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("system")
            .to_string();
        if let Some(tx) = progress_tx {
            let _ = tx.send(EngineStatus::Ready {
                executable: sys.to_string_lossy().into_owned(),
                source: format!("system:{label}"),
            });
        }
        return Ok((sys, format!("system:{label}")));
    }

    if let Some(cached) = cached_headless_shell_path() {
        if let Some(tx) = progress_tx {
            let _ = tx.send(EngineStatus::Ready {
                executable: cached.to_string_lossy().into_owned(),
                source: "cached:chrome-headless-shell".to_string(),
            });
        }
        return Ok((cached, "cached:chrome-headless-shell".to_string()));
    }

    let _guard = download_lock().lock().await;
    if let Some(cached) = cached_headless_shell_path() {
        return Ok((cached, "cached:chrome-headless-shell".to_string()));
    }

    if let Some(tx) = progress_tx {
        let _ = tx.send(EngineStatus::Downloading {
            downloaded_bytes: 0,
            total_bytes: None,
        });
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()?;
    let manifest_url =
        "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";
    let manifest: CftKnownGoodResponse = client
        .get(manifest_url)
        .send()
        .await
        .context("Failed to fetch Chrome for Testing manifest")?
        .error_for_status()?
        .json()
        .await
        .context("Invalid Chrome for Testing manifest JSON")?;

    let platform = chrome_for_testing_platform();
    let asset = manifest
        .channels
        .stable
        .downloads
        .chrome_headless_shell
        .into_iter()
        .find(|d| d.platform == platform)
        .ok_or_else(|| anyhow!("No chrome-headless-shell download for platform '{platform}'"))?;

    let version_dir = browsers_cache_root().join(&manifest.channels.stable.version);
    tokio::fs::create_dir_all(&version_dir).await?;
    let zip_path = version_dir.join("chrome-headless-shell.zip");

    let resp = client
        .get(&asset.url)
        .send()
        .await
        .context("Failed to download chrome-headless-shell archive")?
        .error_for_status()?;
    let total_bytes = resp.content_length();
    let mut downloaded_bytes: u64 = 0;

    let mut file = tokio::fs::File::create(&zip_path).await?;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        tokio::io::AsyncWriteExt::write_all(&mut file, &chunk).await?;
        downloaded_bytes += chunk.len() as u64;
        if let Some(tx) = progress_tx {
            let _ = tx.send(EngineStatus::Downloading {
                downloaded_bytes,
                total_bytes,
            });
        }
    }
    tokio::io::AsyncWriteExt::flush(&mut file).await?;
    drop(file);

    extract_zip(&zip_path, &version_dir).await?;
    let _ = tokio::fs::remove_file(&zip_path).await;

    let binary = find_headless_shell_in_dir(&version_dir)
        .ok_or_else(|| anyhow!("Extracted chrome-headless-shell binary not found"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(&binary) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(&binary, perms);
        }
    }

    if let Some(tx) = progress_tx {
        let _ = tx.send(EngineStatus::Ready {
            executable: binary.to_string_lossy().into_owned(),
            source: "downloaded:chrome-headless-shell".to_string(),
        });
    }

    Ok((binary, "downloaded:chrome-headless-shell".to_string()))
}

async fn extract_zip(zip_path: &Path, dest_dir: &Path) -> Result<()> {
    #[cfg(target_os = "macos")]
    let status = tokio::process::Command::new("ditto")
        .arg("-x")
        .arg("-k")
        .arg(zip_path)
        .arg(dest_dir)
        .status()
        .await
        .context("Failed to spawn ditto to extract chrome-headless-shell")?;

    #[cfg(target_os = "linux")]
    let status = tokio::process::Command::new("unzip")
        .arg("-q")
        .arg("-o")
        .arg(zip_path)
        .arg("-d")
        .arg(dest_dir)
        .status()
        .await
        .context("Failed to spawn unzip to extract chrome-headless-shell")?;

    #[cfg(target_os = "windows")]
    let status = tokio::process::Command::new("tar")
        .arg("-xf")
        .arg(zip_path)
        .arg("-C")
        .arg(dest_dir)
        .status()
        .await
        .context("Failed to spawn tar to extract chrome-headless-shell")?;

    if !status.success() {
        return Err(anyhow!(
            "Failed to extract archive {} (exit status {status})",
            zip_path.display()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_mapping_matches_chrome_for_testing() {
        assert_eq!(
            chrome_for_testing_platform_for("macos", "aarch64"),
            "mac-arm64"
        );
        assert_eq!(chrome_for_testing_platform_for("macos", "x86_64"), "mac-x64");
        assert_eq!(
            chrome_for_testing_platform_for("windows", "x86_64"),
            "win64"
        );
        assert_eq!(
            chrome_for_testing_platform_for("linux", "x86_64"),
            "linux64"
        );
    }

    #[test]
    fn detects_headless_shell_binary_name() {
        assert!(is_headless_shell_binary(Path::new(
            "/tmp/chrome-headless-shell"
        )));
        assert!(is_headless_shell_binary(Path::new(
            "C:\\cache\\chrome-headless-shell.exe"
        )));
        assert!(!is_headless_shell_binary(Path::new(
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        )));
    }
}
