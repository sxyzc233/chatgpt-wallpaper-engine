# Restores ChatGPT / Codex shortcuts backed up by install-shortcuts.ps1.
$ErrorActionPreference = 'Stop'
$dirs = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
) | Select-Object -Unique
$restored = 0
foreach ($d in $dirs) {
  if (-not (Test-Path $d)) { continue }
  $baks = Get-ChildItem -Path $d -Filter '*.chatgpt-wallpaper.bak' -Recurse -ErrorAction SilentlyContinue
  foreach ($bak in $baks) {
    $orig = $bak.FullName.Substring(0, $bak.FullName.Length - '.chatgpt-wallpaper.bak'.Length)
    Copy-Item -LiteralPath $bak.FullName -Destination $orig -Force
    Remove-Item -LiteralPath $bak.FullName -Force
    $restored++
    Write-Output "restored: $orig"
  }
}
# remove the standalone panel shortcut created by install-shortcuts.ps1
$panelLnk = Join-Path (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs') 'ChatGPT 壁纸面板.lnk'
if (Test-Path -LiteralPath $panelLnk) {
  Remove-Item -LiteralPath $panelLnk -Force
  Write-Output "removed: $panelLnk"
}
Write-Output "done, restored=$restored"
