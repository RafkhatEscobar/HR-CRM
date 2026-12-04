@echo off
setlocal
set "manifest=%~dp0scripts\com.voronkahr.bridge.json"
if not exist "%manifest%" (
  echo The HR bridge manifest is missing. Extract the full archive first.
  pause
  exit /b 1
)
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.voronkahr.bridge" /ve /t REG_SZ /d "%manifest%" /f >nul
if errorlevel 1 goto failed
reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.voronkahr.bridge" /ve /t REG_SZ /d "%manifest%" /f >nul
if errorlevel 1 goto failed
echo HR bridge installed for Chrome and Edge.
pause
exit /b 0

:failed
echo Could not register the HR bridge for the current Windows user.
pause
exit /b 1
