@echo off
rem Holy Grail War co-op: starts the game + room server on this PC and opens a Cloudflare Quick Tunnel.
rem The link to send to friends is printed below. No deploy, no Cloudflare account. Close this window (or Ctrl+C) to stop.
cd /d "%~dp0"
title Holy Grail War - co-op server
set WRANGLER_SEND_METRICS=false

rem Node 22.12+ is needed: use the portable one in %LOCALAPPDATA%\cupnight-coop-tools if it is there, else the node on PATH
set "NODE=node"
for /d %%D in ("%LOCALAPPDATA%\cupnight-coop-tools\node-v22*") do if exist "%%D\node.exe" set "NODE=%%D\node.exe"

echo Starting the co-op server... the friends link appears below in a few seconds.
echo.
"%NODE%" dev\coop\share.js %*
echo.
echo The server has stopped.
pause
