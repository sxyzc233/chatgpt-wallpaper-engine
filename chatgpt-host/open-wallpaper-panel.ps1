# Opens the standalone ChatGPT wallpaper control panel (no Qoder app needed).
# Ensures the local host server (127.0.0.1:24510) is running, then opens /panel in an Edge app window
# (falls back to the default browser if Edge is not installed).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$hostScript = Join-Path $repo 'qoder-host\host-server.mjs'
$hostPort = 24510
$hostBase = "http://127.0.0.1:$hostPort"
$panelUrl = "$hostBase/panel"
$logFile = Join-Path $env:APPDATA 'qoder-wallpaper-engine\launcher.log'

function Write-Log([string]$msg) {
  try {
    $dir = Split-Path -Parent $logFile
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    Add-Content -LiteralPath $logFile -Value ("{0} [panel] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg)
  } catch { }
}

function Test-HostHealthy {
  try {
    $r = Invoke-WebRequest -Uri "$hostBase/health" -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200 -and $r.Content -match '"ok":true')
  } catch { return $false }
}

function Find-Node {
  $cands = @()
  if ($env:QODER_WP_NODE) { $cands += $env:QODER_WP_NODE }
  $cands += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  $cands += (Join-Path $env:ProgramFiles 'nodejs\node.exe')
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return 'node.exe'
}

function Find-Edge {
  $cands = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe')
  )
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return ''
}

$healthy = Test-HostHealthy
if (-not $healthy) {
  if (-not (Test-Path -LiteralPath $hostScript)) {
    Write-Log "host script missing: $hostScript"
  } else {
    $node = Find-Node
    Write-Log "starting wallpaper host with $node"
    try {
      Start-Process -FilePath $node -ArgumentList ('"' + $hostScript + '"') -WorkingDirectory (Split-Path -Parent $hostScript) -WindowStyle Hidden | Out-Null
    } catch {
      Write-Log "failed to start host: $($_.Exception.Message)"
    }
    for ($i = 0; $i -lt 50; $i++) {
      Start-Sleep -Milliseconds 200
      if (Test-HostHealthy) { $healthy = $true; break }
    }
  }
}

if (-not $healthy) {
  Write-Log "wallpaper host still unhealthy after start attempt; opening $panelUrl anyway"
}

$edge = Find-Edge
if ($edge) {
  Write-Log "opening panel in Edge app window: $panelUrl"
  Start-Process -FilePath $edge -ArgumentList @("--app=$panelUrl", '--window-size=1440,920') | Out-Null
} else {
  Write-Log "Edge not found; opening panel in default browser: $panelUrl"
  Start-Process $panelUrl | Out-Null
}
