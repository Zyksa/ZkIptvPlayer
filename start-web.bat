@echo off
rem Pour ceux qui ont copié le dépôt Git. Pour simplement utiliser ZkPlayer, voir README.md :
rem la version à installer ne demande ni Node.js, ni construction.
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

rem Cette copie est écrite en dernier. Absente ou différente : l'installation a été
rem interrompue, ou ZkPlayer a été mis à jour et demande d'autres dépendances.
fc /b package-lock.json "node_modules\.zkplayer-lock.json" >nul 2>nul
if errorlevel 1 (
  echo Installation des dépendances, la première fois et après certaines mises à jour...
  call npm ci --no-audit --no-fund || goto :error
  copy /y package-lock.json "node_modules\.zkplayer-lock.json" >nul || goto :error
)

rem Toujours reconstruire : une ancienne interface ne correspondrait plus au serveur.
call npm run web || goto :error
goto :eof

:error
echo.
echo ZkPlayer n'a pas pu démarrer.
pause
exit /b 1
