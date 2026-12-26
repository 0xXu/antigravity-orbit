import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  buildMacLaunchAgentPlist,
  getAutoStartStatus,
  hasRemoteDebuggingPortArg,
  isInstalledDaemonMissing,
  resolveInstalledDaemonLocation,
  resolveWindowsDesktopExePath,
  setAutoStartEnabled,
} from '../packages/core/dist/main.js';
import { DEFAULT_CONFIG, normalizeConfig } from '../packages/shared/dist/index.js';

describe('core/platform: Windows desktop console', () => {
  const daemon = 'D:\\工具 & Apps\\Orbit\\resources\\core\\daemon.mjs';
  const desktop = 'D:\\工具 & Apps\\Orbit\\antigravity-orbit-desktop.exe';
  const env = { LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local', ProgramFiles: 'C:\\Program Files' };
  const local = env.LOCALAPPDATA + '\\Antigravity Orbit\\antigravity-orbit-desktop.exe';
  const legacy = env.ProgramFiles + '\\Antigravity Orbit\\Antigravity Orbit.exe';

  it('prefers the bundled desktop sibling over other installations, then falls back to known names', (t) => {
    const files = new Set([desktop, local, legacy]);
    t.mock.method(fs, 'lstatSync', (file) => ({ isFile: () => files.has(file) }));
    assert.equal(resolveWindowsDesktopExePath(undefined, daemon, env), desktop);
    files.delete(desktop);
    assert.equal(resolveWindowsDesktopExePath(undefined, daemon, env), local);
    files.delete(local);
    assert.equal(resolveWindowsDesktopExePath(undefined, daemon, env), legacy);
    files.delete(legacy);
    assert.equal(resolveWindowsDesktopExePath(undefined, daemon, env), null);
  });

  it('does not search the working directory, arbitrary ancestors, or remote paths', (t) => {
    const probe = t.mock.method(fs, 'lstatSync', () => ({ isFile: () => true }));
    for (const entry of [
      'resources\\core\\daemon.mjs',
      'D:\\Downloads\\portable\\core\\daemon.mjs',
      'D:\\project\\packages\\core\\dist\\main.js',
      '\\\\server\\share\\resources\\core\\daemon.mjs',
    ]) {
      assert.equal(resolveWindowsDesktopExePath(undefined, entry, { ProgramFiles: 'relative' }), null);
    }
    assert.equal(probe.mock.callCount(), 0);
  });
});

describe('core/platform: autostart LaunchAgent & bare-host CDP detection', () => {
  it('writes and removes macOS independent daemon LaunchAgent plist cleanly in an isolated home directory', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-autostart-test-'));
    try {
      const initial = getAutoStartStatus({ platform: 'darwin', homeDir: tmpHome });
      assert.equal(initial.supported, true);
      assert.equal(initial.enabled, false);

      const enabled = setAutoStartEnabled(true, {
        platform: 'darwin',
        homeDir: tmpHome,
        nodeBinOverride: '/usr/local/bin/node',
        daemonScriptOverride: '/Applications/Antigravity Orbit.app/Contents/Resources/resources/core/daemon.mjs',
        channelsDirOverride: '/Applications/Antigravity Orbit.app/Contents/Resources/resources/channels',
        applyService: false,
      });
      assert.equal(enabled.enabled, true);
      assert.ok(fs.existsSync(enabled.targetPath));

      const plist = fs.readFileSync(enabled.targetPath, 'utf8');
      assert.ok(plist.includes('dev.antigravityorbit.daemon'));
      assert.ok(plist.includes('/usr/local/bin/node'));
      assert.ok(plist.includes('daemon.mjs'));
      assert.ok(plist.includes('ANTIGRAVITY_ORBIT_CHANNELS_DIR'));
      assert.ok(plist.includes('<key>KeepAlive</key>'));
      assert.ok(plist.includes('<key>SuccessfulExit</key>'));
      assert.ok(plist.includes('<key>RunAtLoad</key>'));

      const disabled = setAutoStartEnabled(false, {
        platform: 'darwin',
        homeDir: tmpHome,
        applyService: false,
      });
      assert.equal(disabled.enabled, false);
      assert.ok(!fs.existsSync(enabled.targetPath));
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('escapes XML special characters in macOS LaunchAgent paths', () => {
    const plist = buildMacLaunchAgentPlist({
      nodeBin: '/opt/node/bin/node',
      daemonScript: '/Applications/A&B <Orbit>.app/daemon.mjs',
      channelsDir: '/Applications/A&B <Orbit>.app/channels',
    });
    assert.ok(plist.includes('/Applications/A&amp;B &lt;Orbit&gt;.app/daemon.mjs'));
  });

  it('detects --remote-debugging-port in Antigravity process arguments', () => {
    assert.equal(
      hasRemoteDebuggingPortArg('/Applications/Antigravity.app/Contents/MacOS/Electron --remote-debugging-port=0'),
      true,
    );
    assert.equal(
      hasRemoteDebuggingPortArg('/Applications/Antigravity.app/Contents/MacOS/Electron --remote-debugging-port 9222'),
      true,
    );
    assert.equal(
      hasRemoteDebuggingPortArg('/Applications/Antigravity.app/Contents/MacOS/Electron'),
      false,
    );
  });

  it('normalizes autoStartOnLogin and autoAttachBareHost config booleans', () => {
    assert.equal(DEFAULT_CONFIG.autoStartOnLogin, false);
    assert.equal(DEFAULT_CONFIG.autoAttachBareHost, true);
    const next = normalizeConfig({ autoStartOnLogin: true, autoAttachBareHost: false });
    assert.equal(next.autoStartOnLogin, true);
    assert.equal(next.autoAttachBareHost, false);
  });

  it('tracks installed macOS .app bundle and detects removal when uninstalled', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-uninstall-test-'));
    try {
      const appDir = path.join(tmpRoot, 'Antigravity Orbit.app');
      const daemonFile = path.join(appDir, 'Contents', 'Resources', 'resources', 'core', 'daemon.mjs');
      fs.mkdirSync(path.dirname(daemonFile), { recursive: true });
      fs.writeFileSync(daemonFile, '// mock daemon');

      const loc = resolveInstalledDaemonLocation(daemonFile);
      assert.equal(loc.tracked, true);
      assert.equal(loc.entryPath, path.resolve(daemonFile));
      assert.equal(loc.appBundlePath, path.resolve(appDir));
      assert.equal(isInstalledDaemonMissing(loc), false);

      // Simulate user dragging Antigravity Orbit.app to Trash / uninstalling
      fs.rmSync(appDir, { recursive: true, force: true });
      assert.equal(isInstalledDaemonMissing(loc), true);

      // Dev script paths outside installed bundles remain untracked
      const devScript = path.join(tmpRoot, 'packages', 'core', 'dist', 'main.js');
      fs.mkdirSync(path.dirname(devScript), { recursive: true });
      fs.writeFileSync(devScript, '// dev main');
      const devLoc = resolveInstalledDaemonLocation(devScript);
      assert.equal(devLoc.tracked, false);
      assert.equal(isInstalledDaemonMissing(devLoc), false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
