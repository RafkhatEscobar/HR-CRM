@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0START-CRM.ps1"
if errorlevel 1 pause
