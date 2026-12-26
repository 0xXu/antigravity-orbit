# CI only. The debug shell can show/hide the native window without a Vite server.
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true') { throw 'Requires a Windows Actions runner' }

$tauri = Join-Path $PSScriptRoot '../packages/desktop/src-tauri'
$root = Join-Path $env:RUNNER_TEMP "Orbit & 测试-$([guid]::NewGuid())"
$exe = Join-Path $root 'antigravity-orbit-desktop.exe'
$env:ANTIGRAVITY_ORBIT_STATE_DIR = Join-Path $root 'state'
$env:ANTIGRAVITY_ORBIT_DISABLE_CDP = '1'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $root 'webview'
$env:LOCALAPPDATA = Join-Path $root 'local'
$sessionPath = Join-Path $env:ANTIGRAVITY_ORBIT_STATE_DIR 'ipc-session.json'

# MainWindowHandle can pick Tao's visible zero-sized event window instead
# of the hidden webview. Track the actual console HWND across both checks.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OrbitWindow {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(IntPtr className, string title);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);
}
'@

function Wait-OrbitWindow([bool]$visible) {
    $deadline = [datetime]::UtcNow.AddSeconds(30)
    do {
        $desktop.Refresh()
        if ($desktop.HasExited) { throw "Desktop exited with code $($desktop.ExitCode)" }
        $ready = Test-Path -LiteralPath $sessionPath
        $handle = [OrbitWindow]::FindWindow([IntPtr]::Zero, 'Antigravity Orbit')
        [uint32]$ownerId = 0
        [void][OrbitWindow]::GetWindowThreadProcessId($handle, [ref]$ownerId)
        $shown = [OrbitWindow]::IsWindowVisible($handle)
        $instances = @(Get-Process -Name 'antigravity-orbit-desktop' | Where-Object { $_.Path -eq $exe })
        if ($ready -and $ownerId -eq $desktop.Id -and $shown -eq $visible -and $instances.Count -eq 1) {
            Write-Host "PID $ownerId console HWND $handle visible=$shown"
            return $handle
        }
        Start-Sleep -Milliseconds 200
    } while ([datetime]::UtcNow -lt $deadline)
    throw "Expected PID $($desktop.Id) visible=$visible. IPC ready=$ready, HWND=$handle, owner=$ownerId, visible=$shown, instances=$($instances.Count)"
}

try {
    New-Item -ItemType Directory -Path $env:ANTIGRAVITY_ORBIT_STATE_DIR -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $env:ANTIGRAVITY_ORBIT_STATE_DIR 'config.json') -Value '{"autoLaunchAntigravity":false,"autoAttachBareHost":false}'
    Copy-Item -LiteralPath (Join-Path $tauri 'target/debug/antigravity-orbit-desktop.exe') -Destination $exe
    Get-ChildItem -LiteralPath (Join-Path $tauri 'target/debug') -Filter '*.dll' | Copy-Item -Destination $root
    Copy-Item -LiteralPath (Join-Path $tauri 'resources') -Destination $root -Recurse
    $desktop = Start-Process -FilePath $exe -ArgumentList '--hidden' -WorkingDirectory $root -NoNewWindow -PassThru
    $hiddenWindow = Wait-OrbitWindow $false

    $session = Get-Content -Raw -LiteralPath $sessionPath | ConvertFrom-Json
    $name = $session.endpoint.Substring('\\.\pipe\'.Length)
    $pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $name, 'InOut', 'Asynchronous')
    $pipe.Connect(5000)
    $request = @{ id = 'wake'; authToken = $session.authToken; method = 'console.open' } | ConvertTo-Json -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($request + [Environment]::NewLine)
    $pipe.Write($bytes, 0, $bytes.Length)
    $reader = [IO.StreamReader]::new($pipe)
    do {
        $line = $reader.ReadLineAsync()
        if (-not $line.Wait(5000) -or -not $line.Result) { throw 'No response from Core' }
        $reply = $line.Result | ConvertFrom-Json
    } while ($reply.type -eq 'event')
    if ($reply.id -ne 'wake' -or -not $reply.ok) { throw 'Core rejected console.open' }

    $restoredWindow = Wait-OrbitWindow $true
    if ($restoredWindow -ne $hiddenWindow) { throw 'The original console window was replaced' }
    Write-Host "console.open restored the original hidden window in PID $($desktop.Id) without a duplicate."
} finally {
    if ($pipe) { $pipe.Dispose() }
    if ($desktop -and -not $desktop.HasExited) {
        $desktop.Kill($true)
        $desktop.WaitForExit()
    }
    # WebView2 child processes can take a moment to release their profile.
    for ($attempt = 0; $attempt -lt 20 -and (Test-Path -LiteralPath $root); $attempt++) {
        Remove-Item -LiteralPath $root -Force -Recurse -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 200
    }
}
