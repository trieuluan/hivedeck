import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const electronBin = require('electron');

const frontendPort = process.env.FRONTEND_PORT || '3001';
const backendPort = process.env.BACKEND_PORT || '3002';
const previewProxyPort = process.env.PREVIEW_PROXY_PORT || '3003';
const vkAllowedOrigins =
  process.env.VK_ALLOWED_ORIGINS || `http://localhost:${frontendPort}`;

const sharedEnv = {
  ...process.env,
  FRONTEND_PORT: frontendPort,
  BACKEND_PORT: backendPort,
  PREVIEW_PROXY_PORT: previewProxyPort,
  VK_ALLOWED_ORIGINS: vkAllowedOrigins,
  DISABLE_WORKTREE_CLEANUP: process.env.DISABLE_WORKTREE_CLEANUP || '1',
  RUST_LOG: process.env.RUST_LOG || 'info',
  ELECTRON_DEV: '1',
};

const spawnedChildren = [];

function spawnGroup(cmd, args, cwd) {
  const child = spawn(cmd, args, {
    cwd,
    env: sharedEnv,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  });
  spawnedChildren.push(child);
  return child;
}

function killGroup(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (process.platform !== 'win32' && child.pid) {
      process.kill(-child.pid, 'SIGTERM');
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    try {
      child.kill();
    } catch {
      // already exited
    }
  }
}

let cleaningUp = false;
function cleanupAndExit(code = 0) {
  if (cleaningUp) return;
  cleaningUp = true;
  for (const child of spawnedChildren) {
    killGroup(child);
  }
  process.exit(code);
}

process.on('SIGINT', () => cleanupAndExit(130));
process.on('SIGTERM', () => cleanupAndExit(143));

async function isReachable(url, requireOk = false) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(800) });
    return requireOk ? res.ok : true;
  } catch {
    return false;
  }
}

async function waitForUrl(url, label, requireOk = false, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isReachable(url, requireOk)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

async function main() {
  // 1. Build Electron main/preload bundles first
  const buildRes = spawnSync('node', ['build.mjs'], {
    cwd: __dirname,
    env: sharedEnv,
    stdio: 'inherit',
  });
  if (buildRes.status !== 0) {
    process.exit(buildRes.status ?? 1);
  }

  // 2. Start Backend & Vite automatically if not already running
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const backendUrl = `http://127.0.0.1:${backendPort}/api/health`;
  const frontendUrl = `http://localhost:${frontendPort}/`;

  if (!(await isReachable(backendUrl, true))) {
    console.log(`[electron:dev] Starting Rust backend on :${backendPort}...`);
    spawnGroup(pnpmCmd, ['run', 'backend:dev:watch'], repoRoot);
  } else {
    console.log(`[electron:dev] Reusing running Rust backend on :${backendPort}`);
  }

  if (!(await isReachable(frontendUrl, false))) {
    console.log(`[electron:dev] Starting Vite frontend on :${frontendPort}...`);
    spawnGroup(pnpmCmd, ['run', 'local-web:dev'], repoRoot);
  } else {
    console.log(`[electron:dev] Reusing running Vite frontend on :${frontendPort}`);
  }

  // 3. Wait until both are ready
  await Promise.all([
    waitForUrl(backendUrl, 'Rust backend', true),
    waitForUrl(frontendUrl, 'Vite frontend', false),
  ]);

  // 4. Launch Electron window
  console.log('[electron:dev] Launching HiveDeck Electron...');
  const electronProc = spawn(electronBin, ['.'], {
    cwd: __dirname,
    env: sharedEnv,
    stdio: 'inherit',
  });
  spawnedChildren.push(electronProc);

  electronProc.on('exit', (code) => {
    cleanupAndExit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[electron:dev] Error:', err);
  cleanupAndExit(1);
});
