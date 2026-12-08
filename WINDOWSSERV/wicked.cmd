@echo off
rem Control the installed server:  wicked status | update | backup | restart | pause | resume | logs | uninstall
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0wicked.ps1" %*
