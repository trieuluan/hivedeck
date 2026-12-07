use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    time::Duration,
};

use axum::{
    Extension, Json, Router,
    extract::State,
    response::Json as ResponseJson,
    routing::{get, post},
};
use db::models::{
    execution_process::{ExecutionProcess, ExecutionProcessRunReason, ExecutionProcessStatus},
    repo::Repo,
    session::{CreateSession, Session},
    workspace::Workspace,
    workspace_repo::WorkspaceRepo,
};
use deployment::Deployment;
use executors::actions::{
    ExecutorAction, ExecutorActionType,
    script::{ScriptContext, ScriptRequest, ScriptRequestLanguage},
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use services::services::container::ContainerService;
use tokio::process::Command;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use utils::response::ApiResponse;
use uuid::Uuid;

use crate::{DeploymentImpl, error::ApiError};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlutterDevice {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub is_emulator: bool,
    pub is_booted: bool,
}

#[derive(Debug, Serialize)]
pub struct FlutterDevicesResponse {
    pub devices: Vec<FlutterDevice>,
}

#[derive(Debug, Deserialize)]
pub struct FlutterRunRequest {
    pub device_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FlutterActionKind {
    HotReload,
    HotRestart,
    DebugPaint,
}

#[derive(Debug, Deserialize)]
pub struct FlutterActionRequest {
    pub action: FlutterActionKind,
    pub vm_service_uri: Option<String>,
    pub enabled: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct FlutterActionResponse {
    pub ok: bool,
    pub method: String,
}

#[derive(Debug, Deserialize)]
pub struct FlutterScreenshotRequest {
    pub device_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FlutterScreenshotResponse {
    pub path: String,
    pub filename: String,
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/devices", get(list_flutter_devices))
        .route("/run", post(start_flutter_run))
        .route("/action", post(run_flutter_action))
        .route("/screenshot", post(capture_simulator_screenshot))
}

pub fn pid_file_path(workspace_id: Uuid) -> PathBuf {
    std::env::temp_dir().join(format!("hivekanban-flutter-{workspace_id}.pid"))
}

pub fn is_valid_device_id(id: &str) -> bool {
    let trimmed = id.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 128
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':'))
}

pub fn normalize_loopback_vm_ws_uri(raw: &str) -> Result<String, ApiError> {
    let mut parsed = url::Url::parse(raw.trim())
        .map_err(|_| ApiError::BadRequest("Invalid VM Service URI".to_string()))?;

    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "ws" {
        return Err(ApiError::Forbidden(
            "VM Service URI must use http:// or ws://".to_string(),
        ));
    }

    let Some(host) = parsed.host_str() else {
        return Err(ApiError::BadRequest(
            "Missing host in VM Service URI".to_string(),
        ));
    };
    if !matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1") {
        return Err(ApiError::Forbidden(
            "VM Service URI must target loopback localhost/127.0.0.1".to_string(),
        ));
    }
    if parsed.port().is_none() {
        return Err(ApiError::BadRequest(
            "VM Service URI must specify a port".to_string(),
        ));
    }

    if scheme == "http" {
        let _ = parsed.set_scheme("ws");
    }

    let path = parsed.path().trim_end_matches('/');
    let ws_path = if path.ends_with("/ws") {
        path.to_string()
    } else if path.is_empty() {
        "/ws".to_string()
    } else {
        format!("{path}/ws")
    };
    parsed.set_path(&ws_path);
    parsed.set_query(None);
    parsed.set_fragment(None);

    Ok(parsed.to_string())
}

pub fn resolve_binary_in(
    bin_name: &str,
    path_env: Option<&std::ffi::OsStr>,
    home_dir: Option<&Path>,
    extra_candidates: &[PathBuf],
) -> PathBuf {
    if let Some(paths) = path_env {
        for dir in std::env::split_paths(paths) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return candidate;
            }
        }
    }

    if let Some(home) = home_dir {
        let home_candidates = if bin_name == "flutter" {
            vec![
                home.join("Development/flutter/bin/flutter"),
                home.join("development/flutter/bin/flutter"),
                home.join("Developer/flutter/bin/flutter"),
                home.join("flutter/bin/flutter"),
                home.join("fvm/default/bin/flutter"),
            ]
        } else if bin_name == "adb" {
            vec![
                home.join("Library/Android/sdk/platform-tools/adb"),
                home.join("Android/Sdk/platform-tools/adb"),
            ]
        } else {
            Vec::new()
        };
        for candidate in home_candidates {
            if candidate.is_file() {
                return candidate;
            }
        }
    }

    for candidate in extra_candidates {
        if candidate.is_file() {
            return candidate.clone();
        }
    }

    PathBuf::from(bin_name)
}

pub fn resolve_flutter_binary() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let extras = [
        PathBuf::from("/opt/homebrew/bin/flutter"),
        PathBuf::from("/usr/local/bin/flutter"),
    ];
    resolve_binary_in(
        "flutter",
        std::env::var_os("PATH").as_deref(),
        home.as_deref(),
        &extras,
    )
}

pub fn resolve_adb_binary() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let extras = [
        PathBuf::from("/opt/homebrew/bin/adb"),
        PathBuf::from("/usr/local/bin/adb"),
    ];
    resolve_binary_in(
        "adb",
        std::env::var_os("PATH").as_deref(),
        home.as_deref(),
        &extras,
    )
}

pub fn parse_flutter_devices_json(raw: &str) -> Vec<FlutterDevice> {
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    items
        .into_iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_str()?.trim().to_string();
            let raw_name = item.get("name")?.as_str()?.trim().to_string();
            if id.is_empty() || raw_name.is_empty() {
                return None;
            }
            let name = if id == "web-server" {
                "Web Server (Preview trong HiveKanban)".to_string()
            } else {
                raw_name
            };
            let platform = item
                .get("targetPlatform")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            let is_emulator = item
                .get("emulator")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            Some(FlutterDevice {
                id,
                name,
                platform,
                is_emulator,
                is_booted: true,
            })
        })
        .collect()
}

pub fn parse_simctl_devices_json(raw: &str) -> Vec<FlutterDevice> {
    let Ok(Value::Object(root)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    let Some(Value::Object(runtimes)) = root.get("devices") else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for (runtime_id, list) in runtimes {
        if !runtime_id.to_ascii_lowercase().contains("ios") {
            continue;
        }
        let Some(arr) = list.as_array() else {
            continue;
        };
        for item in arr {
            let available = item
                .get("isAvailable")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            if !available {
                continue;
            }
            let Some(udid) = item.get("udid").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let state = item
                .get("state")
                .and_then(|v| v.as_str())
                .unwrap_or("Shutdown");
            out.push(FlutterDevice {
                id: udid.to_string(),
                name: name.to_string(),
                platform: "ios".to_string(),
                is_emulator: true,
                is_booted: state.eq_ignore_ascii_case("Booted"),
            });
        }
    }
    out
}

async fn resolve_flutter_working_dir(workspace: &Workspace, repos: &[Repo]) -> Option<String> {
    let container_ref = workspace.container_ref.as_deref().map(PathBuf::from);
    for repo in repos {
        let base_dir = match &container_ref {
            Some(root) if tokio::fs::metadata(root.join(&repo.name)).await.is_ok() => {
                root.join(&repo.name)
            }
            _ => repo.path.clone(),
        };

        if tokio::fs::metadata(base_dir.join("pubspec.yaml"))
            .await
            .is_ok()
        {
            return Some(repo.name.clone());
        }

        if let Ok(mut rd) = tokio::fs::read_dir(&base_dir).await {
            while let Ok(Some(entry)) = rd.next_entry().await {
                let Ok(file_type) = entry.file_type().await else {
                    continue;
                };
                if !file_type.is_dir() {
                    continue;
                }
                if tokio::fs::metadata(entry.path().join("pubspec.yaml"))
                    .await
                    .is_ok()
                {
                    let sub = entry.file_name().to_string_lossy().into_owned();
                    return Some(format!("{}/{}", repo.name, sub));
                }
            }
        }
    }
    None
}

pub async fn list_flutter_devices(
    Extension(_workspace): Extension<Workspace>,
) -> Result<ResponseJson<ApiResponse<FlutterDevicesResponse>>, ApiError> {
    let mut devices: Vec<FlutterDevice> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let flutter_bin = resolve_flutter_binary();
    let flutter_output = match tokio::time::timeout(
        Duration::from_secs(15),
        Command::new(&flutter_bin)
            .args(["devices", "--machine", "--show-web-server-device"])
            .output(),
    )
    .await
    {
        Ok(Ok(out)) if out.status.success() => Some(out),
        Ok(Ok(_)) => tokio::time::timeout(
            Duration::from_secs(15),
            Command::new(&flutter_bin)
                .args(["devices", "--machine"])
                .output(),
        )
        .await
        .ok()
        .and_then(Result::ok)
        .filter(|out| out.status.success()),
        _ => None,
    };

    if let Some(out) = flutter_output {
        let text = String::from_utf8_lossy(&out.stdout);
        for dev in parse_flutter_devices_json(&text) {
            if seen.insert(dev.id.clone()) {
                devices.push(dev);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(Ok(out)) = tokio::time::timeout(
            Duration::from_secs(3),
            Command::new("xcrun")
                .args(["simctl", "list", "devices", "available", "-j"])
                .output(),
        )
        .await
            && out.status.success()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for dev in parse_simctl_devices_json(&text) {
                if seen.insert(dev.id.clone()) {
                    devices.push(dev);
                }
            }
        }
    }

    devices.sort_by(|a, b| {
        b.is_booted
            .cmp(&a.is_booted)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(ResponseJson(ApiResponse::success(FlutterDevicesResponse {
        devices,
    })))
}

pub async fn start_flutter_run(
    Extension(workspace): Extension<Workspace>,
    State(deployment): State<DeploymentImpl>,
    Json(payload): Json<FlutterRunRequest>,
) -> Result<ResponseJson<ApiResponse<ExecutionProcess>>, ApiError> {
    let device_id = payload.device_id.trim().to_string();
    if !is_valid_device_id(&device_id) {
        return Err(ApiError::BadRequest(
            "Invalid Flutter device_id".to_string(),
        ));
    }

    let pool = &deployment.db().pool;
    let existing_dev_servers =
        ExecutionProcess::find_running_dev_servers_by_workspace(pool, workspace.id).await?;
    for dev_server in existing_dev_servers {
        let _ = deployment
            .container()
            .stop_execution(&dev_server, ExecutionProcessStatus::Killed)
            .await;
    }

    deployment
        .container()
        .ensure_container_exists(&workspace)
        .await?;

    let repos = WorkspaceRepo::find_repos_for_workspace(pool, workspace.id).await?;
    let Some(working_dir_rel) = resolve_flutter_working_dir(&workspace, &repos).await else {
        return Err(ApiError::BadRequest(
            "Không tìm thấy pubspec.yaml trong workspace Flutter".to_string(),
        ));
    };

    #[cfg(target_os = "macos")]
    if Uuid::parse_str(&device_id).is_ok() {
        let _ = Command::new("xcrun")
            .args(["simctl", "boot", &device_id])
            .output()
            .await;
        let _ = Command::new("open")
            .args(["-a", "Simulator"])
            .output()
            .await;
    }

    let pid_path = pid_file_path(workspace.id);
    let _ = tokio::fs::remove_file(&pid_path).await;

    let quoted_device = shlex::try_quote(&device_id)
        .map_err(|_| ApiError::BadRequest("Invalid device_id characters".to_string()))?;
    let pid_str = pid_path.to_string_lossy().into_owned();
    let quoted_pid = shlex::try_quote(&pid_str)
        .map_err(|_| ApiError::BadRequest("Invalid PID path".to_string()))?;

    let session = match Session::find_latest_by_workspace_id(pool, workspace.id).await? {
        Some(s) => s,
        None => {
            Session::create(
                pool,
                &CreateSession {
                    executor: Some("flutter-run".to_string()),
                    name: None,
                },
                Uuid::new_v4(),
                workspace.id,
            )
            .await?
        }
    };

    let flutter_bin = resolve_flutter_binary();
    let flutter_bin_str = flutter_bin.to_string_lossy().into_owned();
    let quoted_flutter_bin = shlex::try_quote(&flutter_bin_str)
        .map_err(|_| ApiError::BadRequest("Invalid flutter binary path".to_string()))?;
    let path_export = match flutter_bin.parent().filter(|p| !p.as_os_str().is_empty()) {
        Some(bin_dir) => {
            let bin_dir_str = bin_dir.to_string_lossy().into_owned();
            let quoted_bin_dir = shlex::try_quote(&bin_dir_str)
                .map_err(|_| ApiError::BadRequest("Invalid flutter bin dir".to_string()))?;
            format!("export PATH={quoted_bin_dir}:\"$PATH\"; ")
        }
        None => String::new(),
    };

    let executor_action = ExecutorAction::new(
        ExecutorActionType::ScriptRequest(ScriptRequest {
            script: format!(
                "{path_export}{quoted_flutter_bin} run -d {quoted_device} --pid-file {quoted_pid}"
            ),
            language: ScriptRequestLanguage::Bash,
            context: ScriptContext::DevServer,
            working_dir: Some(working_dir_rel),
        }),
        None,
    );

    let execution_process = deployment
        .container()
        .start_execution(
            &workspace,
            &session,
            &executor_action,
            &ExecutionProcessRunReason::DevServer,
        )
        .await?;

    Ok(ResponseJson(ApiResponse::success(execution_process)))
}

#[cfg(unix)]
async fn try_signal_flutter_pid(workspace_id: Uuid, signal_name: &str) -> bool {
    let path = pid_file_path(workspace_id);
    let Ok(raw) = tokio::fs::read_to_string(&path).await else {
        return false;
    };
    let Ok(pid) = raw.trim().parse::<u32>() else {
        return false;
    };
    if pid == 0 {
        return false;
    }

    // Verify PID belongs to flutter/dart before sending USR1/USR2.
    let Ok(ps_out) = Command::new("ps")
        .args(["-p", &pid.to_string(), "-o", "command="])
        .output()
        .await
    else {
        return false;
    };
    if !ps_out.status.success() {
        return false;
    }
    let cmdline = String::from_utf8_lossy(&ps_out.stdout).to_ascii_lowercase();
    if !cmdline.contains("flutter") && !cmdline.contains("dart") {
        return false;
    }

    Command::new("kill")
        .args(["-s", signal_name, &pid.to_string()])
        .status()
        .await
        .is_ok_and(|s| s.success())
}

async fn vm_rpc_call(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    id: &str,
    method: &str,
    params: Value,
) -> Result<Value, ApiError> {
    let payload = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": method,
        "params": params,
    });
    ws.send(WsMessage::Text(payload.to_string().into()))
        .await
        .map_err(|e| ApiError::BadRequest(format!("VM Service send failed: {e}")))?;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(4);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err(ApiError::BadRequest("VM Service RPC timed out".to_string()));
        }
        let next = tokio::time::timeout(remaining, ws.next())
            .await
            .map_err(|_| ApiError::BadRequest("VM Service RPC timed out".to_string()))?;
        let Some(frame) = next else {
            return Err(ApiError::BadRequest(
                "VM Service connection closed".to_string(),
            ));
        };
        let msg = frame.map_err(|e| ApiError::BadRequest(format!("VM Service read error: {e}")))?;
        if let WsMessage::Text(text) = msg
            && let Ok(val) = serde_json::from_str::<Value>(&text)
            && val.get("id").and_then(|v| v.as_str()) == Some(id)
        {
            if let Some(err) = val.get("error") {
                return Err(ApiError::BadRequest(format!("VM Service error: {err}")));
            }
            return Ok(val.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

async fn invoke_vm_service_action(
    vm_service_uri: &str,
    action: &FlutterActionKind,
    enabled: bool,
) -> Result<(), ApiError> {
    let ws_uri = normalize_loopback_vm_ws_uri(vm_service_uri)?;
    let (mut ws, _) = tokio::time::timeout(
        Duration::from_secs(4),
        tokio_tungstenite::connect_async(&ws_uri),
    )
    .await
    .map_err(|_| ApiError::BadRequest("Timed out connecting to Dart VM Service".to_string()))?
    .map_err(|e| ApiError::BadRequest(format!("Cannot connect to Dart VM Service: {e}")))?;

    let vm_info = vm_rpc_call(&mut ws, "1", "getVM", json!({})).await?;
    let isolate_id = vm_info
        .get("isolates")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|iso| iso.get("id"))
        .and_then(|id| id.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| ApiError::BadRequest("No active Flutter isolate found".to_string()))?;

    match action {
        FlutterActionKind::HotReload => {
            let _ = vm_rpc_call(
                &mut ws,
                "2",
                "reloadSources",
                json!({ "isolateId": isolate_id }),
            )
            .await;
            let _ = vm_rpc_call(
                &mut ws,
                "3",
                "ext.flutter.reassemble",
                json!({ "isolateId": isolate_id }),
            )
            .await?;
        }
        FlutterActionKind::HotRestart => {
            let _ = vm_rpc_call(
                &mut ws,
                "2",
                "ext.flutter.reassemble",
                json!({ "isolateId": isolate_id }),
            )
            .await?;
        }
        FlutterActionKind::DebugPaint => {
            let _ = vm_rpc_call(
                &mut ws,
                "2",
                "ext.flutter.debugPaint",
                json!({
                    "isolateId": isolate_id,
                    "enabled": if enabled { "true" } else { "false" },
                }),
            )
            .await?;
        }
    }

    let _ = ws.close(None).await;
    Ok(())
}

pub async fn run_flutter_action(
    Extension(workspace): Extension<Workspace>,
    Json(payload): Json<FlutterActionRequest>,
) -> Result<ResponseJson<ApiResponse<FlutterActionResponse>>, ApiError> {
    #[cfg(unix)]
    match payload.action {
        FlutterActionKind::HotReload => {
            if try_signal_flutter_pid(workspace.id, "USR1").await {
                return Ok(ResponseJson(ApiResponse::success(FlutterActionResponse {
                    ok: true,
                    method: "signal:SIGUSR1".to_string(),
                })));
            }
        }
        FlutterActionKind::HotRestart => {
            if try_signal_flutter_pid(workspace.id, "USR2").await {
                return Ok(ResponseJson(ApiResponse::success(FlutterActionResponse {
                    ok: true,
                    method: "signal:SIGUSR2".to_string(),
                })));
            }
        }
        FlutterActionKind::DebugPaint => {}
    }

    let Some(vm_uri) = payload.vm_service_uri.as_deref() else {
        return Err(ApiError::BadRequest(
            "Chưa tìm thấy tiến trình flutter run hoặc Dart VM Service URI".to_string(),
        ));
    };

    invoke_vm_service_action(vm_uri, &payload.action, payload.enabled.unwrap_or(true)).await?;
    Ok(ResponseJson(ApiResponse::success(FlutterActionResponse {
        ok: true,
        method: "vm_service".to_string(),
    })))
}

async fn has_valid_png_header(path: &Path) -> bool {
    let Ok(bytes) = tokio::fs::read(path).await else {
        return false;
    };
    bytes.len() > 8 && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
}

pub async fn capture_simulator_screenshot(
    Extension(workspace): Extension<Workspace>,
    Json(payload): Json<FlutterScreenshotRequest>,
) -> Result<ResponseJson<ApiResponse<FlutterScreenshotResponse>>, ApiError> {
    if let Some(dev_id) = payload.device_id.as_deref()
        && !is_valid_device_id(dev_id)
    {
        return Err(ApiError::BadRequest("Invalid device_id".to_string()));
    }

    let dir = utils::path::get_hivekanban_home_dir()
        .join("screenshots")
        .join(workspace.id.to_string());
    tokio::fs::create_dir_all(&dir).await?;

    let filename = format!("sim-{}.png", chrono::Utc::now().format("%H%M%S"));
    let out_path = dir.join(&filename);
    let out_str = out_path.to_string_lossy().into_owned();

    let requested_dev = payload.device_id.as_deref().map(str::trim);
    let looks_android = requested_dev.is_some_and(|d| {
        d.starts_with("emulator-")
            || (Uuid::parse_str(d).is_err() && d != "booted" && d != "macos" && d != "chrome")
    });

    let mut captured = false;

    #[cfg(target_os = "macos")]
    if !looks_android {
        let sim_target = match requested_dev {
            Some(d) if Uuid::parse_str(d).is_ok() => d,
            _ => "booted",
        };
        if let Ok(out) = Command::new("xcrun")
            .args(["simctl", "io", sim_target, "screenshot", &out_str])
            .output()
            .await
            && out.status.success()
            && has_valid_png_header(&out_path).await
        {
            captured = true;
        }
    }

    if !captured {
        let adb_bin = resolve_adb_binary();
        let mut adb = Command::new(adb_bin);
        if let Some(serial) = requested_dev.filter(|_| looks_android) {
            adb.args(["-s", serial]);
        }
        adb.args(["exec-out", "screencap", "-p"]);
        if let Ok(out) = adb.output().await
            && out.status.success()
            && out.stdout.starts_with(b"\x89PNG\r\n\x1a\n")
        {
            tokio::fs::write(&out_path, &out.stdout).await?;
            captured = true;
        }
    }

    if !captured {
        let _ = tokio::fs::remove_file(&out_path).await;
        return Err(ApiError::BadRequest(
            "Không chụp được Simulator/Emulator đang chạy. Hãy đảm bảo iOS Simulator hoặc Android Emulator đã bật.".to_string(),
        ));
    }

    Ok(ResponseJson(ApiResponse::success(
        FlutterScreenshotResponse {
            path: out_str,
            filename,
        },
    )))
}

#[cfg(test)]
mod tests {
    use super::{
        is_valid_device_id, normalize_loopback_vm_ws_uri, parse_flutter_devices_json,
        parse_simctl_devices_json,
    };

    #[test]
    fn validates_device_ids() {
        assert!(is_valid_device_id("A1B2C3D4-1111-2222-3333-444455556666"));
        assert!(is_valid_device_id("emulator-5554"));
        assert!(is_valid_device_id("chrome"));
        assert!(is_valid_device_id("192.168.1.5:5555"));
        assert!(!is_valid_device_id(""));
        assert!(!is_valid_device_id("bad id; rm -rf /"));
        assert!(!is_valid_device_id("$(whoami)"));
    }

    #[test]
    fn restricts_vm_uri_to_loopback_and_normalizes_ws_path() {
        assert_eq!(
            normalize_loopback_vm_ws_uri("http://127.0.0.1:54321/abc=/").unwrap(),
            "ws://127.0.0.1:54321/abc=/ws"
        );
        assert_eq!(
            normalize_loopback_vm_ws_uri("ws://localhost:54321/abc=/ws").unwrap(),
            "ws://localhost:54321/abc=/ws"
        );
        assert!(normalize_loopback_vm_ws_uri("http://example.com:54321/abc=/").is_err());
        assert!(normalize_loopback_vm_ws_uri("file:///tmp/socket").is_err());
        assert!(normalize_loopback_vm_ws_uri("http://127.0.0.1/abc=/").is_err());
    }

    #[test]
    fn parses_flutter_and_simctl_devices() {
        let flutter_json = r#"[
            {"id":"ABC-123","name":"iPhone 16 Pro","targetPlatform":"ios","emulator":true},
            {"id":"macos","name":"macOS","targetPlatform":"darwin","emulator":false}
        ]"#;
        let devs = parse_flutter_devices_json(flutter_json);
        assert_eq!(devs.len(), 2);
        assert_eq!(devs[0].id, "ABC-123");
        assert!(devs[0].is_booted);

        let simctl_json = r#"{
            "devices": {
                "com.apple.CoreSimulator.SimRuntime.iOS-18-2": [
                    {"udid":"SIM-1","name":"iPhone 16 Pro","state":"Shutdown","isAvailable":true},
                    {"udid":"SIM-2","name":"iPhone SE","state":"Booted","isAvailable":false}
                ],
                "com.apple.CoreSimulator.SimRuntime.watchOS-11-0": [
                    {"udid":"WATCH-1","name":"Apple Watch","state":"Shutdown","isAvailable":true}
                ]
            }
        }"#;
        let sims = parse_simctl_devices_json(simctl_json);
        assert_eq!(sims.len(), 1);
        assert_eq!(sims[0].id, "SIM-1");
        assert!(!sims[0].is_booted);
    }

    #[test]
    fn resolves_flutter_binary_from_home_fallback_when_path_is_minimal() {
        let temp = tempfile::tempdir().unwrap();
        let flutter_bin = temp.path().join("Development/flutter/bin/flutter");
        std::fs::create_dir_all(flutter_bin.parent().unwrap()).unwrap();
        std::fs::write(&flutter_bin, "#!/bin/sh\n").unwrap();

        let resolved = super::resolve_binary_in(
            "flutter",
            Some(std::ffi::OsStr::new("/usr/bin:/bin")),
            Some(temp.path()),
            &[],
        );
        assert_eq!(resolved, flutter_bin);
    }
}
