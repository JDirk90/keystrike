@echo off
title KeyStrike Piano Game - PC Mode
cd /d "%~dp0"

echo ============================================================
echo   KeyStrike — Family Piano Hero (PC Quick Launch)
echo ============================================================
echo.
echo   Opening http://localhost:5173 in your browser...
echo   Keep this window open while playing. Press Ctrl+C to stop.
echo ============================================================
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:5173'"
call npm.cmd run dev
if errorlevel 1 (
    echo.
    echo Something went wrong starting the server.
    pause
)
