# One-shot re-apply after a ChatGPT / Codex desktop update (or any time something looks off).
# Ensures the shared wallpaper host + injector are running, refreshes the ChatGPT shortcuts
# (re-wrapping them and fixing stale versioned icons), and checks whether the running
# ChatGPT was started with the debugging port. Use -RestartChatGPT to close and relaunch it.
param([switch]$RestartChatGPT)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$dataDir = Join-Path $env:APPDATA 'qoder-wallpaper-engine'
$logFile = Join-Path $dataDir 'launcher.log'
$hostPort = if ($env:QODER_WP_PORT) { $env:QODER_WP_PORT } else { '24510' }
$injectorPort = if ($env:CHATGPT_WP_PORT) { $env:CHATGPT_WP_PORT } else { '24620' }
$cdpPort = if ($env:CHATGPT_CDP_PORT) { $env:CHATGPT_CDP_PORT } else { '24610' }

function Write-Log([string]$msg) {
  Write-Output $msg
  try {
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
    $line = '{0} [reapply] {1}' -f (Get-Date -Format 'yyyy/MM/dd HH:mm:ss'), $msg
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

Write-Log 'start re-apply'

# 1) Shared wallpaper host (24510)
$hostBase = "http://127.0.0.1:$hostPort"
if (Test-Healthy $hostBase) {
  Write-Log "host $hostPort already healthy"
} else {
  $hostScript = Join-Path $repo 'qoder-host\host-server.mjs'
  if (Test-Path -LiteralPath $hostScript) {
    $node = Find-Node
    Write-Log "starting host with $node"
    Start-Process -FilePath $node -ArgumentList @($hostScript) -WorkingDirectory $repo -WindowStyle Hidden
    if (Wait-Healthy $hostBase 8) { Write-Log "host $hostPort started" } else { Write-Log "WARN: host $hostPort did not become healthy" }
  } else {
    Write-Log "WARN: host script not found: $hostScript"
  }
}

# 2) ChatGPT injector (24620)
$injectorBase = "http://127.0.0.1:$injectorPort"
if (Test-Healthy $injectorBase) {
  Write-Log "injector $injectorPort already healthy"
} else {
  $injectorScript = Join-Path $root 'injector.mjs'
  if (Test-Path -LiteralPath $injectorScript) {
    $node = Find-Node
    $env:CHATGPT_WP_PORT = $injectorPort
    $env:CHATGPT_CDP_PORT = $cdpPort
    $env:QODER_WP_PORT = $hostPort
    Write-Log "starting injector with $node"
    Start-Process -FilePath $node -ArgumentList @($injectorScript) -WorkingDirectory $root -WindowStyle Hidden
    if (Wait-Healthy $injectorBase 5) { Write-Log "injector $injectorPort started" } else { Write-Log "WARN: injector $injectorPort did not become healthy" }
  } else {
    Write-Log "WARN: injector script not found: $injectorScript"
  }
}

# 3) Re-wrap / repair ChatGPT shortcuts (fixes stale Store version icon paths)
$install = Join-Path $root 'install-shortcuts.ps1'
if (Test-Path -LiteralPath $install) {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $install | ForEach-Object { Write-Log $_ }
} else {
  Write-Log "WARN: install-shortcuts.ps1 not found"
}

# 4) Inspect running ChatGPT and CDP attachment
$procs = @(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' OR Name='chatgpt-desktop.exe'" -ErrorAction SilentlyContinue)
$debugProc = @($procs | Where-Object { $_.CommandLine -match 'remote-debugging-port' })
$cdpOk = $false
try {
  $r = Invoke-WebRequest -Uri "http://127.0.0.1:$cdpPort/json/list" -UseBasicParsing -TimeoutSec 2
  if ($r.StatusCode -eq 200 -and $r.Content -match 'app://') { $cdpOk = $true }
} catch { }
$injector = $null
try {
  $ir = Invoke-WebRequest -Uri ($injectorBase + '/health') -UseBasicParsing -TimeoutSec 2
  $injector = $ir.Content | ConvertFrom-Json
} catch { }

$needRestart = $false
if ($procs.Count -gt 0) {
  if ($debugProc.Count -eq 0) {
    Write-Log 'ChatGPT is running without --remote-debugging-port (started outside the wallpaper shortcut).'
    $needRestart = $true
  } elseif (-not $cdpOk) {
    Write-Log 'ChatGPT has the debug flag but CDP port is not answering yet (still starting up?).'
  } elseif ($injector -and -not $injector.attached) {
    Write-Log 'CDP is up but injector is not attached yet; waiting a few seconds.'
    Start-Sleep -Seconds 3
    try {
      $ir = Invoke-WebRequest -Uri ($injectorBase + '/health') -UseBasicParsing -TimeoutSec 2
      $injector = $ir.Content | ConvertFrom-Json
    } catch { }
  }
} else {
  Write-Log 'ChatGPT is not running. Start it from the ChatGPT shortcut when needed.'
}

if ($RestartChatGPT -and ($procs.Count -gt 0)) {
  Write-Log 'RestartChatGPT: closing running ChatGPT...'
  foreach ($p in $procs) {
    try { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null } catch { }
  }
  Start-Sleep -Seconds 2
  $vbs = Join-Path $root 'launch-chatgpt-wallpaper.vbs'
  if (Test-Path -LiteralPath $vbs) {
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList @('"' + $vbs + '"')
    Write-Log 'relaunched ChatGPT via wallpaper launcher; waiting for attach...'
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 1
      try {
        $ir = Invoke-WebRequest -Uri ($injectorBase + '/health') -UseBasicParsing -TimeoutSec 2
        $j = $ir.Content | ConvertFrom-Json
        if ($j.attached -and $j.targetUrl -match '^app://') { $injector = $j; break }
      } catch { }
    }
  } else { Write-Log "WARN: launcher script not found: $vbs" }
  $needRestart = $false
}

# 5) Final report
$healthyHost = Test-Healthy $hostBase
$healthyInj = Test-Healthy $injectorBase
if ($injector) {
  Write-Log ("status: host={0} injector={1} attached={2} target={3}" -f $healthyHost, $healthyInj, $injector.attached, $injector.targetUrl)
} else {
  Write-Log ("status: host={0} injector={1} (no health json)" -f $healthyHost, $healthyInj)
}
if ($needRestart) {
  Write-Log 'ACTION NEEDED: fully quit ChatGPT (including tray) and start it via the ChatGPT shortcut, or re-run this script with -RestartChatGPT.'
}
Write-Log 'done'
