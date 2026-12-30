' Opens the standalone ChatGPT wallpaper control panel without a console window.
Option Explicit
Dim shell, fso, rootDir, ps1
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
ps1 = rootDir & "\open-wallpaper-panel.ps1"
If Not fso.FileExists(ps1) Then
  MsgBox "Missing script: " & ps1, 16, "ChatGPT 壁纸面板"
  WScript.Quit 1
End If
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, False
