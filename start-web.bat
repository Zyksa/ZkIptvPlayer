@echo off
rem For a copy of the Git repository. To simply use ZkPlayer, see README.md: the version
rem to install needs neither Node.js nor a build.
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title ZkPlayer (mode web)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installez-le depuis https://nodejs.org/ puis relancez.
  goto :error
)
node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 20 || (major === 20 && minor >= 19) ? 0 : 1)"
if errorlevel 1 (
  echo Cette version de Node.js est trop ancienne. Il faut la version 20.19 ou une plus récente : https://nodejs.org/
  goto :error
)

rem This copy is written last. Missing or different: the installation was interrupted,
rem or ZkPlayer was updated and needs other dependencies.
fc /b package-lock.json "node_modules\.zkplayer-lock.json" >nul 2>nul
if errorlevel 1 (
  echo Installation des dépendances, la première fois et après certaines mises à jour...
  call npm ci --no-audit --no-fund || goto :error
  copy /y package-lock.json "node_modules\.zkplayer-lock.json" >nul || goto :error
)

rem Always build again: an old interface would not match the server any more.
call npm run web || goto :error
goto :eof

:error
echo.
echo ZkPlayer n'a pas pu démarrer.
pause
exit /b 1
