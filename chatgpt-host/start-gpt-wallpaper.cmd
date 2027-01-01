@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-gpt-wallpaper.ps1" %*
if errorlevel 1 (
  echo.
  pause
) else (
  ping -n 3 127.0.0.1 >nul
)
