# One-click reset + launch for ChatGPT wallpaper:
#   ensures shared host (24510), restarts injector (24620), re-wraps shortcuts,
#   closes any running ChatGPT (including tray), launches ChatGPT through the
#   wallpaper launcher (--remote-debugging-port=24610) and waits for CDP attach.
# ASCII-only output so Windows PowerShell 5.1 never garbles console/log text.
param(
  [int]$WaitSeconds = 45
)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$dataDir = Join-Path $env:APPDATA 'qoder-wallpaper-engine'
$logFile = Join-Path $dataDir 'launcher.log'
$hostPort = if ($env:QODER_WP_PORT) { $env:QODER_WP_PORT } else { '24510' }
$injectorPort = if ($env:CHATGPT_WP_PORT) { $env:CHATGPT_WP_PORT } else { '24620' }
$cdpPort = if ($env:CHATGPT_CDP_PORT) { $env:CHATGPT_CDP_PORT } else { '24610' }
$hostBase = "http://127.0.0.1:$hostPort"
$injectorBase = "http://127.0.0.1:$injectorPort"
$hostScript = Join-Path $repo 'qoder-host\host-server.mjs'
$injectorScript = Join-Path $root 'injector.mjs'
$vbs = Join-Path $root 'launch-chatgpt-wallpaper.vbs'
$installShortcuts = Join-Path $root 'install-shortcuts.ps1'

function Write-Log([string]$msg) {
  Write-Output ("[start-gpt] " + $msg)
  try {
    if (-not (Test-Path -LiteralPath $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
    $line = '{0} [start-gpt] {1}' -f (Get-Date -Format 'yyyy/MM/dd HH:mm:ss'), $msg
    Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
  } catch { }
}

function Find-Node {
  $cands = @($env:QODER_WP_NODE,
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'),
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'))
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return 'node.exe'
}

function Test-Healthy([string]$base) {
  try {
    $r = Invoke-WebRequest -Uri ($base + '/health') -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200 -and $r.Content -match '"ok":true')
  } catch { return $false }
}

function Wait-Healthy([string]$base, [int]$seconds) {
  for ($i = 0; $i -lt ($seconds * 2); $i++) {
    if (Test-Healthy $base) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

function Get-InjectorHealth {
  try {
    $r = Invoke-WebRequest -Uri ($injectorBase + '/health') -UseBasicParsing -TimeoutSec 2
    return ($r.Content | ConvertFrom-Json)
  } catch { return $null }
}

function Get-ChatGPTProcs {
  return @(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' OR Name='chatgpt-desktop.exe'" -ErrorAction SilentlyContinue)
}

Write-Log 'start full reset + launch'

# 1) Shared wallpaper host (24510)
if (Test-Healthy $hostBase) {
  Write-Log "host $hostPort already healthy"
} elseif (Test-Path -LiteralPath $hostScript) {
  $node = Find-Node
  Write-Log "starting host with $node"
  Start-Process -FilePath $node -ArgumentList @($hostScript) -WorkingDirectory $repo -WindowStyle Hidden
  if (Wait-Healthy $hostBase 10) { Write-Log "host $hostPort started" }
  else { Write-Log "ERROR: host $hostPort did not become healthy"; exit 1 }
} else {
  Write-Log "ERROR: host script not found: $hostScript"; exit 1
}

# 2) Always restart the ChatGPT injector (24620) so it is fresh for the new ChatGPT process
$stale = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object {
  $_.CommandLine -and ($_.CommandLine -ne $null) -and ($_.CommandLine -match 'injector\.mjs') -and ($_.CommandLine.ToLowerInvariant().Contains($injectorScript.ToLowerInvariant()))
})
if ($stale.Count -gt 0) {
  Write-Log "stopping old injector ($($stale.Count) process)"
  foreach ($p in $stale) {
    try { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null } catch { }
  }
  Start-Sleep -Milliseconds 600
}
if (Test-Path -LiteralPath $injectorScript) {
  $node = Find-Node
  $env:CHATGPT_WP_PORT = $injectorPort
  $env:CHATGPT_CDP_PORT = $cdpPort
  $env:QODER_WP_PORT = $hostPort
  Write-Log "starting injector with $node"
  Start-Process -FilePath $node -ArgumentList @($injectorScript) -WorkingDirectory $root -WindowStyle Hidden
  if (-not (Wait-Healthy $injectorBase 6)) { Write-Log "ERROR: injector $injectorPort did not become healthy"; exit 1 }
} else {
  Write-Log "ERROR: injector script not found: $injectorScript"; exit 1
}

# 3) Re-wrap / repair ChatGPT shortcuts (fixes stale Store version paths after updates)
if (Test-Path -LiteralPath $installShortcuts) {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installShortcuts | ForEach-Object { Write-Log $_ }
} else {
  Write-Log "WARN: install-shortcuts.ps1 not found"
}

# 4) Close any running ChatGPT (window, tray and children) so the debug port can open
$procs = Get-ChatGPTProcs
if ($procs.Count -gt 0) {
  Write-Log "closing running ChatGPT ($($procs.Count) processes)..."
  foreach ($p in $procs) {
    try { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null } catch { }
  }
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    $left = Get-ChatGPTProcs
    if ($left.Count -eq 0) { break }
    foreach ($p in $left) {
      try { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null } catch { }
    }
  }
  $left = Get-ChatGPTProcs
  if ($left.Count -gt 0) {
    Write-Log "ERROR: could not close ChatGPT (pids: $(($left | ForEach-Object { $_.ProcessId }) -join ','))"
    exit 1
  }
  Write-Log 'ChatGPT closed'
} else {
  Write-Log 'ChatGPT not running'
}
Start-Sleep -Milliseconds 800

# 5) Launch through the wallpaper launcher (adds --remote-debugging-port)
if (-not (Test-Path -LiteralPath $vbs)) { Write-Log "ERROR: launcher missing: $vbs"; exit 1 }
Write-Log 'launching ChatGPT via wallpaper launcher...'
Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList @('"' + $vbs + '"')

# 6) Wait for injector attach
$attached = $false
$health = $null
$cdpOk = $false
for ($i = 0; $i -lt $WaitSeconds; $i++) {
  Start-Sleep -Seconds 1
  if (-not $cdpOk) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$cdpPort/json/list" -UseBasicParsing -TimeoutSec 2
      if ($r.StatusCode -eq 200 -and $r.Content -match 'app://') { $cdpOk = $true }
    } catch { }
  }
  $health = Get-InjectorHealth
  if ($health -and $health.attached -and ($health.targetUrl -match '^app://')) { $attached = $true; break }
}

if ($health) {
  Write-Log ("status: host={0} injector={1} cdp={2} attached={3} target={4}" -f (Test-Healthy $hostBase), (Test-Healthy $injectorBase), $cdpOk, $health.attached, $health.targetUrl)
}
if ($attached) {
  Start-Sleep -Seconds 2
  Write-Log 'OK: ChatGPT wallpaper is active'
  exit 0
} else {
  Write-Log "ERROR: ChatGPT did not attach within $WaitSeconds seconds"
  Write-Log 'Try running this script again, or check %APPDATA%\qoder-wallpaper-engine\chatgpt-host.log'
  exit 1
}
