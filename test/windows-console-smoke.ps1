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

function Wait-OrbitWindow([bool]$visible) {
    $deadline = [datetime]::UtcNow.AddSeconds(30)
    do {
        $desktop.Refresh()
        if ($desktop.HasExited) { throw "Desktop exited with code $($desktop.ExitCode)" }
        $ready = Test-Path -LiteralPath $sessionPath
        $shown = $desktop.MainWindowHandle -ne [IntPtr]::Zero
        if ($ready -and $shown -eq $visible) {
            $instances = @(Get-Process -Name 'antigravity-orbit-desktop' | Where-Object { $_.Path -eq $exe })
            if ($instances.Count -eq 1 -and $instances[0].Id -eq $desktop.Id) { return }
        }
        Start-Sleep -Milliseconds 200
    } while ([datetime]::UtcNow -lt $deadline)
    throw "Expected a single window with visible=$visible. IPC ready=$ready, visible=$shown, instances=$($instances.Count)"
}

try {
    New-Item -ItemType Directory -Path $env:ANTIGRAVITY_ORBIT_STATE_DIR -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $env:ANTIGRAVITY_ORBIT_STATE_DIR 'config.json') -Value '{"autoLaunchAntigravity":false,"autoAttachBareHost":false}'
    Copy-Item -LiteralPath (Join-Path $tauri 'target/debug/antigravity-orbit-desktop.exe') -Destination $exe
    Get-ChildItem -LiteralPath (Join-Path $tauri 'target/debug') -Filter '*.dll' | Copy-Item -Destination $root
    Copy-Item -LiteralPath (Join-Path $tauri 'resources') -Destination $root -Recurse
    $desktop = Start-Process -FilePath $exe -ArgumentList '--hidden' -WorkingDirectory $root -NoNewWindow -PassThru
    Wait-OrbitWindow $false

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

    Wait-OrbitWindow $true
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
