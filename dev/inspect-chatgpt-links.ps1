$ErrorActionPreference = 'SilentlyContinue'
$alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\chatgpt-desktop.exe'
"alias exists: $(Test-Path $alias)"
if (Test-Path $alias) { Get-Item $alias | Select-Object FullName, Length, LinkType, Target | Format-List }
$dirs = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
) | Select-Object -Unique
$sh = New-Object -ComObject WScript.Shell
$rows = New-Object System.Collections.ArrayList
foreach ($d in $dirs) {
  if (-not (Test-Path $d)) { continue }
  foreach ($lnk in (Get-ChildItem -Path $d -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue)) {
    $sc = $sh.CreateShortcut($lnk.FullName)
    if ($lnk.Name -match 'ChatGPT|Codex' -or $sc.TargetPath -match 'ChatGPT|OpenAI\.Codex|chatgpt-desktop') {
      [void]$rows.Add([pscustomobject]@{ Lnk = $lnk.FullName; Target = $sc.TargetPath; Args = $sc.Arguments; Icon = $sc.IconLocation; Desc = $sc.Description })
    }
  }
}
$rows | Format-List
