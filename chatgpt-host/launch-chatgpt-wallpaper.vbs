' ChatGPT (Codex desktop) wallpaper launcher.
' Ensures the shared Qoder wallpaper host (24510) and the ChatGPT injector (24620) are running,
' then launches ChatGPT with --remote-debugging-port=24610 so the injector can attach over CDP.
' The injector bypasses CSP, injects the glass theme + wallpaper iframe, and hot-reloads CSS.
Option Explicit
Dim shell, fso, hostPort, injectorPort, cdpPort, hostBase, injectorBase, hostScript, injectorScript, logFile, rootDir
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
hostPort = "24510"
injectorPort = "24620"
cdpPort = "24610"
hostBase = "http://127.0.0.1:" & hostPort
injectorBase = "http://127.0.0.1:" & injectorPort
hostScript = fso.GetParentFolderName(rootDir) & "\qoder-host\host-server.mjs"
injectorScript = rootDir & "\injector.mjs"
logFile = shell.ExpandEnvironmentStrings("%APPDATA%") & "\qoder-wallpaper-engine\launcher.log"

Sub LogMsg(msg)
  On Error Resume Next
  Dim dir, f
  dir = fso.GetParentFolderName(logFile)
  If Not fso.FolderExists(dir) Then
    Dim parent
    parent = fso.GetParentFolderName(dir)
    If Not fso.FolderExists(parent) Then fso.CreateFolder(parent)
    fso.CreateFolder(dir)
  End If
  Set f = fso.OpenTextFile(logFile, 8, True)
  f.WriteLine Now & " [chatgpt] " & msg
  f.Close
End Sub

Function IsHealthy(baseUrl)
  Dim http
  IsHealthy = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  If Err.Number <> 0 Then Err.Clear : Exit Function
  http.setTimeouts 400, 400, 400, 600
  http.open "GET", baseUrl & "/health", False
  http.send
  If Err.Number <> 0 Then Err.Clear : Exit Function
  If http.status = 200 And InStr(http.responseText, """ok"":true") > 0 Then IsHealthy = True
  On Error GoTo 0
End Function

Function FindNode()
  Dim cand
  cand = shell.ExpandEnvironmentStrings("%QODER_WP_NODE%")
  If cand <> "%QODER_WP_NODE%" And fso.FileExists(cand) Then FindNode = cand : Exit Function
  cand = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
  If fso.FileExists(cand) Then FindNode = cand : Exit Function
  cand = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
  If fso.FileExists(cand) Then FindNode = cand : Exit Function
  FindNode = "node.exe"
End Function

Function ResolvePackageExe()
  Dim tmp, cmd, base
  ResolvePackageExe = ""
  On Error Resume Next
  tmp = shell.ExpandEnvironmentStrings("%TEMP%\chatgpt-wp-pkg.txt")
  If fso.FileExists(tmp) Then fso.DeleteFile tmp, True
  cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ""(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation | Set-Content -LiteralPath '" & tmp & "' -Encoding ASCII"""
  shell.Run cmd, 0, True
  If Err.Number <> 0 Then Err.Clear : Exit Function
  If fso.FileExists(tmp) Then
    Dim f, loc
    Set f = fso.OpenTextFile(tmp, 1)
    If Not f.AtEndOfStream Then loc = Trim(f.ReadLine())
    f.Close
    If loc <> "" Then
      base = loc & "\app\ChatGPT.exe"
      If fso.FileExists(base) Then ResolvePackageExe = base
    End If
  End If
  On Error GoTo 0
End Function

Function FindChatGPT()
  Dim cand
  cand = shell.ExpandEnvironmentStrings("%CHATGPT_WP_TARGET%")
  If cand <> "%CHATGPT_WP_TARGET%" And fso.FileExists(cand) Then FindChatGPT = cand : Exit Function
  cand = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Microsoft\WindowsApps\chatgpt-desktop.exe")
  If fso.FileExists(cand) Then FindChatGPT = cand : Exit Function
  FindChatGPT = ResolvePackageExe()
End Function

Dim okHost, okInjector, i, nodeExe, target, env, argStr, k
okHost = IsHealthy(hostBase)
If Not okHost Then
  If fso.FileExists(hostScript) Then
    nodeExe = FindNode()
    LogMsg "starting qoder host with " & nodeExe
    On Error Resume Next
    shell.Run """" & nodeExe & """ """ & hostScript & """", 0, False
    If Err.Number <> 0 Then LogMsg "failed to start host node: " & Err.Description : Err.Clear
    On Error GoTo 0
    For i = 1 To 45
      WScript.Sleep 150
      If IsHealthy(hostBase) Then okHost = True : Exit For
    Next
  Else
    LogMsg "host script missing: " & hostScript
  End If
End If

okInjector = IsHealthy(injectorBase)
If Not okInjector And okHost Then
  If fso.FileExists(injectorScript) Then
    nodeExe = FindNode()
    LogMsg "starting chatgpt injector with " & nodeExe
    On Error Resume Next
    shell.Run """" & nodeExe & """ """ & injectorScript & """", 0, False
    If Err.Number <> 0 Then LogMsg "failed to start injector node: " & Err.Description : Err.Clear
    On Error GoTo 0
    For i = 1 To 35
      WScript.Sleep 150
      If IsHealthy(injectorBase) Then okInjector = True : Exit For
    Next
  Else
    LogMsg "injector script missing: " & injectorScript
  End If
End If

argStr = ""
For k = 0 To WScript.Arguments.Count - 1
  argStr = argStr & " """ & Replace(WScript.Arguments(k), """", "\""") & """"
Next

target = FindChatGPT()
If target = "" Then
  LogMsg "ChatGPT executable not found"
  WScript.Quit 1
End If

If okHost Then
  LogMsg "launching " & target & " --remote-debugging-port=" & cdpPort & " injectorHealthy=" & okInjector & argStr
  shell.Run """" & target & """ --remote-debugging-port=" & cdpPort & argStr, 1, False
Else
  LogMsg "wallpaper host unavailable; launching stock ChatGPT without debug port"
  shell.Run """" & target & """" & argStr, 1, False
End If
