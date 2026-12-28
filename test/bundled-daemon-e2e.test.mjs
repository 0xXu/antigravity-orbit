import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DAEMON_BUNDLE = path.join(ROOT_DIR, 'packages/desktop/src-tauri/resources/core/daemon.mjs');
const CHANNELS_DIR = path.join(ROOT_DIR, 'packages/desktop/src-tauri/resources/channels');

let nextReqSeq = 1;

function sendIpc(endpoint, authToken, method, params = {}) {
  return new Promise((resolve, reject) => {
    const reqId = `e2e-${Date.now()}-${nextReqSeq++}`;
    const sock = net.createConnection(endpoint);
    let buf = '';
    let settled = false;
    sock.setEncoding('utf8');
    sock.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    sock.on('close', () => {
      if (!settled) {
        settled = true;
        reject(new Error(`IPC socket closed before response for ${method}`));
      }
    });
    sock.on('data', (chunk) => {
      buf += chunk;
      let idx = buf.indexOf('\n');
      while (idx !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.length > 0) {
          const msg = JSON.parse(line);
          // Skip asynchronous broadcast events (e.g. status.changed / config.changed)
          if (msg.type !== 'event' && msg.id === reqId) {
            settled = true;
            sock.end();
            resolve(msg);
            return;
          }
        }
        idx = buf.indexOf('\n');
      }
    });
    sock.write(`${JSON.stringify({ id: reqId, authToken, method, params })}\n`);
  });
}

async function waitForFile(filePath, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

describe('e2e: bundled desktop Core daemon lifecycle and IPC roundtrip', () => {
  it('does not install process error handlers when imported as a library', async () => {
    const handlers = process.listeners('unhandledRejection');
    await import(pathToFileURL(DAEMON_BUNDLE).href);
    assert.deepEqual(process.listeners('unhandledRejection'), handlers);
  });

  it('still fails fast when startup cannot publish the IPC session', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-bad-boot-'));
    try {
      // Force the atomic session-file rename to reject inside await daemon.start().
      fs.mkdirSync(path.join(dir, 'ipc-session.json'));
      const result = spawnSync(process.execPath, [DAEMON_BUNDLE], {
        cwd: os.tmpdir(),
        env: {
          ...process.env,
          ANTIGRAVITY_ORBIT_STATE_DIR: dir,
          ANTIGRAVITY_ORBIT_DISABLE_CDP: '1',
          ANTIGRAVITY_ORBIT_NO_LAUNCH: '1',
        },
        encoding: 'utf8',
        timeout: 10_000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /ipc-session\.json/);
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('keeps the workspace, installers and bundled channels on the same version', () => {
    const readJson = (file) => JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, file), 'utf8'));
    const { version, workspaces } = readJson('package.json');
    const lock = readJson('package-lock.json');
    assert.equal(lock.version, version);
    assert.equal(lock.packages[''].version, version);
    for (const workspace of workspaces) {
      assert.equal(readJson(path.join(workspace, 'package.json')).version, version, workspace);
      assert.equal(lock.packages[workspace].version, version, `${workspace} lockfile`);
    }
    assert.equal(readJson('packages/desktop/src-tauri/tauri.conf.json').version, version);
    assert.equal(readJson(path.join(CHANNELS_DIR, 'manifest.json')).version, version);
  });

  it('locates the Windows desktop next to a relocated Tauri resources directory', {
    skip: process.platform !== 'win32',
  }, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'Orbit & 测试-'));
    try {
      const bundle = path.join(root, 'resources', 'core', 'daemon.mjs');
      const exe = path.join(root, 'antigravity-orbit-desktop.exe');
      fs.mkdirSync(path.dirname(bundle), { recursive: true });
      fs.copyFileSync(DAEMON_BUNDLE, bundle);
      fs.writeFileSync(exe, '');
      const { resolveWindowsDesktopExePath } = await import(pathToFileURL(bundle).href);
      assert.equal(resolveWindowsDesktopExePath(), fs.realpathSync(exe));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('serves IPC through detached CDP rejections, persists config/usage, and exits cleanly', async () => {
    assert.ok(fs.existsSync(DAEMON_BUNDLE), `Expected bundled daemon at ${DAEMON_BUNDLE}`);
    assert.ok(fs.existsSync(path.join(CHANNELS_DIR, 'manifest.json')), 'Expected bundled channels manifest');

    const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antigravity-orbit-e2e-'));
    const standalone = path.join(tmpStateDir, 'daemon.mjs');
    fs.copyFileSync(DAEMON_BUNDLE, standalone);
    const entry = process.platform === 'win32' ? standalone : path.join(tmpStateDir, 'linked.mjs');
    if (entry !== standalone) fs.symlinkSync(standalone, entry);
    // Trigger real detached rejections after boot, without a debug IPC method
    // or access to a running Antigravity instance.
    const preload = path.join(tmpStateDir, 'reject.mjs');
    fs.writeFileSync(preload, `
      import { pathToFileURL } from 'node:url';
      process.once('message', async () => {
        const { CdpClient } = await import(pathToFileURL(process.argv[1]));
        void new CdpClient('ws://localhost').send('Runtime.evaluate');
        void Promise.reject(new Error('private-rejection-payload'));
        setImmediate(() => process.send('continued'));
      });
    `);
    const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, entry], {
      // Windows helpers such as tasklist may outlive Core and lock their inherited cwd.
      cwd: os.tmpdir(),
      env: {
        ...process.env,
        ANTIGRAVITY_ORBIT_STATE_DIR: tmpStateDir,
        ANTIGRAVITY_ORBIT_CHANNELS_DIR: CHANNELS_DIR,
        ANTIGRAVITY_ORBIT_DISABLE_CDP: '1',
        ANTIGRAVITY_ORBIT_NO_LAUNCH: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    // 'exit' can fire before the child's stdio handles are closed.
    const closed = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));

    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    try {
      const sessionPath = path.join(tmpStateDir, 'ipc-session.json');
      await waitForFile(sessionPath, 5000);
      const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
      assert.ok(session.endpoint, 'ipc-session.json must expose endpoint');
      assert.ok(session.authToken, 'ipc-session.json must expose authToken');

      // 1. daemon.status
      const statusRes = await sendIpc(session.endpoint, session.authToken, 'daemon.status');
      assert.equal(statusRes.ok, true, `daemon.status failed: ${JSON.stringify(statusRes)}`);
      assert.equal(statusRes.result.pid, child.pid);
      assert.ok(statusRes.result.activeChannels.includes('ch01-core'));
      // The updater reports Core's version. A stale bundle repeats the update
      // prompt even if the new desktop installer completed successfully.
      const desktopVersion = JSON.parse(
        fs.readFileSync(path.join(ROOT_DIR, 'packages/desktop/src-tauri/tauri.conf.json'), 'utf8'),
      ).version;
      assert.equal(statusRes.result.version, desktopVersion);

      const continued = once(child, 'message', { signal: AbortSignal.timeout(10_000) });
      child.send('reject');
      const result = await Promise.race([continued, closed]);
      assert.equal(result[0], 'continued', `Core exited during a detached rejection: ${stderr}`);
      const after = await sendIpc(session.endpoint, session.authToken, 'daemon.status');
      assert.equal(after.result.pid, child.pid);

      const openRes = await sendIpc(session.endpoint, session.authToken, 'console.open');
      assert.deepEqual(openRes.result, { ok: true, page: 'overview' });

      // 2. config.patch + config.get
      const patchRes = await sendIpc(session.endpoint, session.authToken, 'config.patch', {
        patch: { theme: 'crystal', privacyMask: true },
      });
      assert.equal(patchRes.ok, true);
      assert.equal(patchRes.result.theme, 'crystal');

      const getRes = await sendIpc(session.endpoint, session.authToken, 'config.get');
      assert.equal(getRes.ok, true);
      assert.equal(getRes.result.theme, 'crystal');
      assert.equal(getRes.result.privacyMask, true);

      // 3. usage.record + usage.summary
      const recRes = await sendIpc(session.endpoint, session.authToken, 'usage.record', {
        trajectoryId: 'e2e-traj-1',
        executionId: 'e2e-exec-1',
        accountEmail: 'e2e@example.com',
        environment: 'local',
        rawModel: 'gemini-2.5-pro-high',
        timestampMs: Date.now(),
        contextTokens: 50_000,
        tokens: {
          inputUncached: 1_000,
          cacheRead: 9_000,
          cacheWrite: 0,
          outputThinking: 500,
          outputReply: 500,
        },
        durationMs: 1200,
      });
      assert.equal(recRes.ok, true);
      assert.equal(recRes.result.inserted, true);

      const summaryRes = await sendIpc(session.endpoint, session.authToken, 'usage.summary', {});
      assert.equal(summaryRes.ok, true);
      assert.equal(summaryRes.result.totalRequests, 1);
      assert.equal(summaryRes.result.totalTokens, 11_000);

      // 4. proxy.diagnose
      const proxyRes = await sendIpc(session.endpoint, session.authToken, 'proxy.diagnose');
      assert.equal(proxyRes.ok, true);
      assert.equal(proxyRes.result.mode, 'off');

      // 5. Graceful shutdown on SIGTERM (Windows TerminateProcess reports code=null, signal='SIGTERM')
      child.kill('SIGTERM');
      const exit = await closed;
      assert.match(stderr, /2 unhandled promise rejection/i);
      assert.doesNotMatch(stderr, /private-rejection-payload/);
      if (process.platform === 'win32') {
        assert.ok(
          exit.code === 0 || exit.signal === 'SIGTERM',
          `Unexpected Windows exit: ${JSON.stringify(exit)} (stderr: ${stderr})`,
        );
      } else {
        assert.equal(exit.code, 0, `Expected clean exit code 0, got ${JSON.stringify(exit)} (stderr: ${stderr})`);
      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      await closed;
      // Windows can briefly retain file locks after process termination.
      await fs.promises.rm(tmpStateDir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});
