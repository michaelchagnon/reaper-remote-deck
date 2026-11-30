@echo off
setlocal
rem ===========================================================================
rem  Remote Deck for REAPER (RD-8) - launcher
rem
rem  Starts Open Stage Control with the RD-8 layout, theme and module that sit
rem  in the same folder as this file.
rem
rem  Open Stage Control is looked for next to this file and in your Downloads,
rem  Desktop and Documents folders. If yours is somewhere else, put the full
rem  path to open-stage-control.exe between the quotes on the next line, e.g.
rem      set "OSC_EXE=D:\Apps\open-stage-control\open-stage-control.exe"
rem ===========================================================================
set "OSC_EXE="

rem  Web port: tablets open http://<this PC's IP address>:8580
set "WEB_PORT=8580"
rem  OSC port REAPER sends meters and time to (Device port in REAPER's OSC settings)
set "OSC_PORT=9000"

set "RD8=%~dp0"
if defined OSC_EXE goto have_exe
call :probe "%RD8%."
if not defined OSC_EXE call :probe "%RD8%.."
if not defined OSC_EXE call :probe "%USERPROFILE%\Downloads"
if not defined OSC_EXE call :probe "%USERPROFILE%\Desktop"
if not defined OSC_EXE call :probe "%USERPROFILE%\Documents"
if not defined OSC_EXE goto no_osc

:have_exe
if not exist "%OSC_EXE%" goto no_osc
if not exist "%RD8%rd8-session.json" goto no_files
if not exist "%RD8%rd8-module.js" goto no_files
if not exist "%RD8%rd8-theme.css" goto no_files
if defined RD8_CHECK goto check
start "" "%OSC_EXE%" -- --load "%RD8%rd8-session.json" --custom-module "%RD8%rd8-module.js" --theme "%RD8%rd8-theme.css" --port %WEB_PORT% --osc-port %OSC_PORT% --client-options hdpi=1
exit /b 0

:check
rem  RD8_CHECK is set by the automated launcher test: report what would be started, start nothing
set OSC_EXE
exit /b 0

:probe
rem  %1 is a folder. Looks for  open-stage-control*\open-stage-control.exe  in it, and one level deeper,
rem  because "Extract All" in Windows puts the unzipped folder inside another folder of the same name.
for /d %%D in ("%~1\open-stage-control*") do call :take "%%~fD"
exit /b 0

:take
if exist "%~1\open-stage-control.exe" set "OSC_EXE=%~1\open-stage-control.exe"
for /d %%E in ("%~1\open-stage-control*") do if exist "%%~fE\open-stage-control.exe" set "OSC_EXE=%%~fE\open-stage-control.exe"
exit /b 0

:no_osc
echo.
echo  Open Stage Control was not found.
echo.
echo  1. Download it, it is free: https://openstagecontrol.ammd.net/download/
echo  2. Unzip it into your Downloads folder
echo  3. Run this file again
echo.
echo  If it is somewhere else, open this file in Notepad and put the full path
echo  to open-stage-control.exe on the line near the top that starts with: set OSC_EXE
echo.
if not defined RD8_CHECK pause
exit /b 1

:no_files
echo.
echo  rd8-session.json, rd8-module.js and rd8-theme.css must be in the same
echo  folder as this file. Copy the whole RD-8 folder again.
echo.
if not defined RD8_CHECK pause
exit /b 2
