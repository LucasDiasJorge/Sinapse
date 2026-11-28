@echo off
rem Instala a Sinapse do zero (veja install.ps1). Dois cliques neste arquivo, ou: "Instalar Sinapse.cmd" -Workspace D:\Estudos
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
