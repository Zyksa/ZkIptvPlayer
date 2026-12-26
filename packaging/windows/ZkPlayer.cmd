@echo off
rem Starts ZkPlayer. Options are passed to the server, for example --no-open.
rem Internal modes: --window runs in the current window, --visible also keeps errors on screen.
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
title ZkPlayer
set "NODE=%~dp0runtime\node.exe"
set "SERVER=%~dp0app\server\web-server.mjs"
rem Read by the next cmd.exe: written in its command, a folder name with "&" would cut it.
set SELF="%~f0"

if not exist "%NODE%" goto missing
if not exist "%SERVER%" goto missing
if not exist "%~dp0app\dist\index.html" goto missing
if "%~1"=="--window" goto window
if "%~1"=="--visible" goto visible

rem Another working directory: an open window would otherwise lock this folder during an update.
start "ZkPlayer" /min /d "%USERPROFILE%" "%ComSpec%" /d /s /c "%%SELF%% --window %*"
exit /b 0

:window
rem On one line: an update may replace this file while the server runs.
"%NODE%" "%SERVER%" %* && exit /b 0
rem The message is in a reduced window that is about to close: start again in sight.
start "ZkPlayer" /d "%USERPROFILE%" "%ComSpec%" /d /s /c "%%SELF%% --visible %*"
exit /b 1

:visible
"%NODE%" "%SERVER%" %* && exit /b 0
echo.
pause
exit /b 1

:missing
echo.
echo   Des fichiers de ZkPlayer sont introuvables.
echo.
echo   Vous avez peut-être ouvert ZkPlayer depuis l'intérieur de l'archive ZIP.
echo   Faites un clic droit sur l'archive, choisissez « Extraire tout »,
echo   puis ouvrez ZkPlayer.cmd dans le dossier extrait.
echo.
pause
exit /b 1
