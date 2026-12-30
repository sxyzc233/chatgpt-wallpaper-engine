@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0reapply-wallpaper.ps1" %*
echo.
pause
