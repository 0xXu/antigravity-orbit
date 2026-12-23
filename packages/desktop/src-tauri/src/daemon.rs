use crate::ipc;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const EXPECTED_DAEMON_VERSION: &str = env!("CARGO_PKG_VERSION");
const DAEMON_START_TIMEOUT_MS: u64 = 5_000;

#[derive(Default)]
pub struct DaemonManager {
    ensure_lock: Mutex<()>,
    child: Mutex<Option<Child>>,
}

fn extract_daemon_version_and_pid(status: &Value) -> (Option<&str>, Option<u32>) {
    let version = status.get("version").and_then(Value::as_str);
    let pid = status
        .get("pid")
        .and_then(Value::as_u64)
        .and_then(|v| u32::try_from(v).ok())
        .filter(|&v| v > 0);
    (version, pid)
}

#[cfg(target_os = "macos")]
fn current_uid() -> Option<String> {
    let out = Command::new("id").arg("-u").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let trimmed = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!trimmed.is_empty()).then_some(trimmed)
}

fn daemon_status() -> Result<Value, String> {
    ipc::send_ipc_call("daemon.status", json!({}))
}

fn wait_for_expected_daemon_version(
    timeout_ms: u64,
    mut child: Option<&mut Child>,
    mut status: impl FnMut() -> Result<Value, String>,
) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let last_error = match status() {
            Ok(reply) => {
                let (version, _) = extract_daemon_version_and_pid(&reply);
                if version == Some(EXPECTED_DAEMON_VERSION) {
                    return Ok(());
                }
                format!(
                    "Core 版本不匹配，预期 {EXPECTED_DAEMON_VERSION}，实际 {}",
                    version.unwrap_or("未知")
                )
            }
            Err(err) => err,
        };
        if let Some(child) = child.as_deref_mut() {
            if let Some(exit) = child.try_wait().map_err(|e| e.to_string())? {
                return Err(format!("Core 守护进程在 IPC 就绪前退出（{exit}）"));
            }
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(format!("等待 Core 守护进程 IPC 就绪超时：{last_error}"));
        }
        std::thread::sleep(remaining.min(Duration::from_millis(100)));
    }
}

// Node's entrypoint resolver can interpret a verbatim drive path as a directory.
// Convert only drive and network paths, never arbitrary device namespaces.
#[cfg(any(windows, test))]
fn windows_node_path(path: PathBuf) -> PathBuf {
    let Some(rest) = path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) else {
        return path;
    };
    if matches!(rest.as_bytes(), [drive, b':', b'\\', ..] if drive.is_ascii_alphabetic()) {
        return PathBuf::from(rest);
    }
    if let Some(unc) = rest.strip_prefix(r"UNC\") {
        return PathBuf::from(format!(r"\\{unc}"));
    }
    path
}

fn wait_for_ipc_down(timeout_ms: u64) -> bool {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    while Instant::now() < deadline {
        if daemon_status().is_err() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    daemon_status().is_err()
}

fn terminate_pid(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    #[cfg(unix)]
    {
        let pid_str = pid.to_string();
        let _ = Command::new("kill")
            .args(["-TERM", &pid_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        std::thread::sleep(Duration::from_millis(180));
        let _ = Command::new("kill")
            .args(["-KILL", &pid_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

impl DaemonManager {
    pub fn ensure_started(&self, app: &AppHandle) -> Result<String, String> {
        let _ensure_guard = self
            .ensure_lock
            .lock()
            .map_err(|_| "Daemon ensure lock poisoned".to_string())?;

        if let Ok(status) = daemon_status() {
            let (running_version, running_pid) = extract_daemon_version_and_pid(&status);
            if running_version == Some(EXPECTED_DAEMON_VERSION) {
                return Ok("already-running".to_string());
            }

            // Replace stale background daemon left running across app upgrades.
            self.stop();

            #[cfg(target_os = "macos")]
            if let Some(home) = dirs::home_dir() {
                let plist = home.join("Library/LaunchAgents/dev.antigravityorbit.daemon.plist");
                if plist.is_file() {
                    if let Some(uid) = current_uid() {
                        let _ = Command::new("/bin/launchctl")
                            .args(["kickstart", "-k", &format!("gui/{uid}/dev.antigravityorbit.daemon")])
                            .stdin(Stdio::null())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status();
                        if wait_for_expected_daemon_version(1_500, None, daemon_status).is_ok() {
                            return Ok("restarted-launchd".to_string());
                        }
                    }
                }
            }

            let _ = ipc::send_ipc_call("daemon.shutdown", json!({}));
            if !wait_for_ipc_down(450) {
                if let Some(pid) = running_pid {
                    terminate_pid(pid);
                    let _ = wait_for_ipc_down(800);
                }
            }
            ipc::remove_session_file();
        }

        let mut guard = self
            .child
            .lock()
            .map_err(|_| "Daemon lock poisoned".to_string())?;

        if let Some(child) = guard.as_mut() {
            let ready = wait_for_expected_daemon_version(
                DAEMON_START_TIMEOUT_MS,
                Some(child),
                daemon_status,
            );
            if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                ready?;
                return Ok("already-running".to_string());
            }
            // The previous child may have exited while we were reconnecting.
            *guard = None;
        }

        let node_bin = resolve_node_binary().ok_or_else(|| {
            "未找到 Node.js 运行时（需 Node >= 26）。请安装 Node.js 或设置 ANTIGRAVITY_ORBIT_NODE_BIN。"
                .to_string()
        })?;
        let (script_path, channels_dir) = resolve_daemon_paths(app).ok_or_else(|| {
            "未找到内置 Core 守护进程脚本（daemon.mjs）。".to_string()
        })?;

        #[cfg(windows)]
        let (script_path, channels_dir) = (
            windows_node_path(script_path),
            channels_dir.map(windows_node_path),
        );

        let mut cmd = Command::new(&node_bin);
        cmd.arg(&script_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        if let Some(ch_dir) = channels_dir {
            cmd.env("ANTIGRAVITY_ORBIT_CHANNELS_DIR", ch_dir);
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("启动 Core 守护进程失败 ({}): {e}", node_bin.display()))?;
        *guard = Some(child);
        // spawn() only creates the process. The next IPC call must be able to
        // use the new session file and pipe immediately when we return.
        wait_for_expected_daemon_version(DAEMON_START_TIMEOUT_MS, guard.as_mut(), daemon_status)?;
        Ok("spawned".to_string())
    }

    pub fn stop(&self) {
        // If macOS independent launchd background daemon is enabled, do not kill
        // the daemon when the desktop console exits.
        #[cfg(target_os = "macos")]
        if let Some(home) = dirs::home_dir() {
            if home
                .join("Library/LaunchAgents/dev.antigravityorbit.daemon.plist")
                .is_file()
            {
                if let Ok(mut guard) = self.child.lock() {
                    *guard = None;
                }
                return;
            }
        }

        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

pub fn resolve_node_binary() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("ANTIGRAVITY_ORBIT_NODE_BIN") {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return Some(p);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        let bin_name = if cfg!(target_os = "windows") {
            "node.exe"
        } else {
            "node"
        };
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let mut candidates = Vec::new();
        if let Some(home) = dirs::home_dir() {
            // Prioritize user-installed ~/.local/share/node-vX.Y.Z (highest semver first)
            collect_semver_node_bins(&home.join(".local/share"), Some("node-"), &mut candidates);
            candidates.push(home.join(".volta/bin/node"));
            candidates.push(home.join(".fnm/current/bin/node"));
            candidates.push(home.join(".asdf/shims/node"));
            collect_semver_node_bins(&home.join(".nvm/versions/node"), None, &mut candidates);
        }
        candidates.push(PathBuf::from("/opt/homebrew/bin/node"));
        candidates.push(PathBuf::from("/usr/local/bin/node"));
        candidates.push(PathBuf::from("/usr/bin/node"));
        for c in candidates {
            if c.is_file() {
                return Some(c);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        for c in [
            PathBuf::from(r"C:\Program Files\nodejs\node.exe"),
            PathBuf::from(r"C:\Program Files (x86)\nodejs\node.exe"),
        ] {
            if c.is_file() {
                return Some(c);
            }
        }
    }

    None
}

#[cfg(target_os = "macos")]
fn parse_node_semver_key(name: &str) -> Option<(u32, u32, u32)> {
    let trimmed = name
        .strip_prefix("node-")
        .unwrap_or(name)
        .strip_prefix('v')
        .unwrap_or(name);
    let mut parts = trimmed.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    let patch = parts
        .next()
        .and_then(|s| s.split('-').next())
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(0);
    Some((major, minor, patch))
}

#[cfg(target_os = "macos")]
fn collect_semver_node_bins(dir: &Path, prefix: Option<&str>, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut matched: Vec<((u32, u32, u32), PathBuf)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if let Some(pfx) = prefix {
                if !name.starts_with(pfx) {
                    return None;
                }
            }
            let ver = parse_node_semver_key(&name)?;
            Some((ver, entry.path().join("bin/node")))
        })
        .collect();
    matched.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, path) in matched {
        out.push(path);
    }
}

fn resolve_daemon_paths(app: &AppHandle) -> Option<(PathBuf, Option<PathBuf>)> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidates = [
            (
                res_dir.join("resources/core/daemon.mjs"),
                res_dir.join("resources/channels"),
            ),
            (res_dir.join("core/daemon.mjs"), res_dir.join("channels")),
        ];
        for (script, channels) in candidates {
            if script.is_file() {
                let ch = channels.is_dir().then_some(channels);
                return Some((script, ch));
            }
        }
    }

    // Development fallback relative to current working directory
    if let Ok(cwd) = std::env::current_dir() {
        for base in [cwd.as_path(), cwd.parent().unwrap_or(cwd.as_path())] {
            if let Some(found) = check_workspace_paths(base) {
                return Some(found);
            }
        }
    }

    None
}

fn check_workspace_paths(root: &Path) -> Option<(PathBuf, Option<PathBuf>)> {
    let bundled = root.join("packages/desktop/src-tauri/resources/core/daemon.mjs");
    if bundled.is_file() {
        let ch = root.join("packages/desktop/src-tauri/resources/channels");
        return Some((bundled, ch.is_dir().then_some(ch)));
    }
    let dev_main = root.join("packages/core/dist/main.js");
    if dev_main.is_file() {
        let ch = root.join("packages/runtime/dist/channels");
        return Some((dev_main, ch.is_dir().then_some(ch)));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expected_daemon_version_matches_installer() {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["version"], EXPECTED_DAEMON_VERSION);
    }

    #[test]
    fn node_paths_handle_windows_drive_and_network_prefixes() {
        for (raw, expected) in [
            (
                r"\\?\C:\用户\Antigravity Orbit\core\daemon.mjs",
                r"C:\用户\Antigravity Orbit\core\daemon.mjs",
            ),
            (r"\\?\UNC\server\share\channels", r"\\server\share\channels"),
            (r"C:\Orbit\daemon.mjs", r"C:\Orbit\daemon.mjs"),
            (r"\\?\Volume{abc}\file", r"\\?\Volume{abc}\file"),
            (r"\\.\pipe\orbit", r"\\.\pipe\orbit"),
        ] {
            assert_eq!(windows_node_path(raw.into()), Path::new(expected));
        }
    }

    #[test]
    fn waits_for_ipc_and_the_new_daemon_version_before_returning() {
        let mut attempts = 0;
        let ready = wait_for_expected_daemon_version(2_000, None, || {
            attempts += 1;
            match attempts {
                1 => Err("Named Pipe connect failed (os error 2)".into()),
                2 => Ok(json!({ "version": "0.1.6" })),
                _ => Ok(json!({ "version": EXPECTED_DAEMON_VERSION })),
            }
        });
        assert_eq!(ready, Ok(()));
        assert_eq!(attempts, 3);
    }

    #[test]
    fn ipc_timeout_includes_the_last_error() {
        let err = wait_for_expected_daemon_version(0, None, || Err("pipe unavailable".into()))
            .unwrap_err();
        assert!(err.contains("pipe unavailable"));
    }

    #[test]
    fn reports_an_early_exit_before_ipc_is_ready() {
        let mut child = Command::new(resolve_node_binary().unwrap())
            .args(["-e", "process.exit(42)"])
            .spawn()
            .unwrap();
        let exit = child.wait().unwrap();
        let err = wait_for_expected_daemon_version(0, Some(&mut child), || Err("offline".into()))
            .unwrap_err();
        assert!(err.contains(&exit.to_string()), "{err}");
    }

    #[test]
    fn finds_node_binary_on_host() {
        assert!(
            resolve_node_binary().is_some(),
            "Expected node binary to be discoverable on PATH or standard install locations"
        );
    }

    #[test]
    fn extracts_daemon_version_and_pid_safely() {
        let valid = json!({ "version": "0.1.7", "pid": 4321 });
        assert_eq!(
            extract_daemon_version_and_pid(&valid),
            (Some("0.1.7"), Some(4321))
        );

        let missing_or_zero = json!({ "pid": 0 });
        assert_eq!(extract_daemon_version_and_pid(&missing_or_zero), (None, None));
    }
}
