# Points ChatGPT / Codex shortcuts (Desktop + Start Menu + taskbar pinned) at the wallpaper launcher.
# Original shortcuts are backed up once as <name>.lnk.chatgpt-wallpaper.bak
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbs = Join-Path $root 'launch-chatgpt-wallpaper.vbs'
if (-not (Test-Path $vbs)) { throw "launcher script missing: $vbs" }
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$sh = New-Object -ComObject WScript.Shell

$resolvedExe = ''
try {
  $pkg = Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1
  if ($pkg) {
    $cand = Join-Path $pkg.InstallLocation 'app\ChatGPT.exe'
    if (Test-Path $cand) { $resolvedExe = $cand }
  }
} catch { }
if (-not $resolvedExe) {
  $alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\chatgpt-desktop.exe'
  if (Test-Path $alias) { $resolvedExe = $alias }
}
Write-Output "ChatGPT executable: $resolvedExe"

$dirs = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
) | Select-Object -Unique
$changed = 0
foreach ($d in $dirs) {
  if (-not (Test-Path $d)) { continue }
  $links = Get-ChildItem -Path $d -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue
  foreach ($lnk in $links) {
    $sc = $sh.CreateShortcut($lnk.FullName)
    # the standalone panel shortcut is ours and must not be re-pointed at the ChatGPT launcher
    if ($sc.Arguments -match 'open-wallpaper-panel\.vbs') { continue }
    $isChatGPT = ($lnk.Name -match 'ChatGPT|Codex') -or ($sc.TargetPath -match 'ChatGPT|OpenAI\.Codex|chatgpt-desktop') -or ($sc.Arguments -match 'ChatGPT|OpenAI\.Codex|chatgpt-desktop')
    if (-not $isChatGPT) { continue }
    if ($sc.TargetPath -match 'wscript\.exe$' -and $sc.Arguments -match 'launch-chatgpt-wallpaper\.vbs') {
      $sc.WorkingDirectory = $root
      $sc.Save()
      Write-Output "OK (already wrapped): $($lnk.FullName)"
      continue
    }
    $bak = $lnk.FullName + '.chatgpt-wallpaper.bak'
    if (-not (Test-Path $bak)) { Copy-Item -LiteralPath $lnk.FullName -Destination $bak -Force }
    $icon = $sc.IconLocation
    $desc = $sc.Description
    $sc.TargetPath = $wscript
    $sc.Arguments = '"' + $vbs + '"'
    $sc.WorkingDirectory = $root
    $iconPath = ($icon -split ',')[0]
    if ((-not $icon) -or ($icon -match '^,') -or ($iconPath -and -not (Test-Path $iconPath))) {
      if ($resolvedExe) { $sc.IconLocation = "$resolvedExe,0" }
    } else {
      $sc.IconLocation = $icon
    }
    if (-not $desc) { $desc = 'ChatGPT (wallpaper)' }
    $sc.Description = $desc
    $sc.Save()
    $changed++
    Write-Output "wrapped: $($lnk.FullName)"
  }
}
$panelVbs = Join-Path $root 'open-wallpaper-panel.vbs'
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
if ((Test-Path $panelVbs) -and (Test-Path $startMenu)) {
  $panelLnk = Join-Path $startMenu 'ChatGPT 壁纸面板.lnk'
  $psc = $sh.CreateShortcut($panelLnk)
  $psc.TargetPath = $wscript
  $psc.Arguments = '"' + $panelVbs + '"'
  $psc.WorkingDirectory = $root
  $psc.Description = 'ChatGPT 壁纸面板（独立控制面板）'
  if ($resolvedExe) { $psc.IconLocation = "$resolvedExe,0" } else { $psc.IconLocation = (Join-Path $env:WINDIR 'System32\shell32.dll') + ',0' }
  $psc.Save()
  Write-Output "panel shortcut: $panelLnk"
}
Write-Output "done, changed=$changed"
