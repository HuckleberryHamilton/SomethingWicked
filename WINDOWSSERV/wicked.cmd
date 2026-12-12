@echo off
rem Control the installed server:  wicked status | link | update | backup | restart | pause | resume | logs | nowake | uninstall
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0wicked.ps1" %*
