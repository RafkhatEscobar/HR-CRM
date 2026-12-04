@echo off
setlocal
cd /d "%~dp0"
"%~dp0runtime\windows\node.exe" "%~dp0scripts\start-home.mjs"
if errorlevel 1 pause
endlocal
