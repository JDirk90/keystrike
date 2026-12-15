@echo off
title KeyStrike Piano Game - Tablet & Roland Server (HTTPS)
cd /d "%~dp0"

echo ============================================================
echo   KeyStrike — Family Piano Hero (Tablet + Roland Mode)
echo ============================================================
echo.
echo Finding your home Wi-Fi address for your Pixel Tablet...
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike '*vEthernet*' -and $_.InterfaceAlias -notlike '*Loopback*' } | Sort-Object InterfaceMetric | Select-Object -First 3 -ExpandProperty IPAddress"`) do (
    echo   Open on Pixel Tablet Chrome:  https://%%i:5173
)
echo.
echo   (First time on tablet: tap "Advanced" -^> "Proceed" to allow
echo    the local HTTPS certificate needed for USB/Bluetooth MIDI.)
echo.
echo   Keep this window open while playing. Press Ctrl+C to stop.
echo ============================================================
echo.

call npm.cmd run dev:https
if errorlevel 1 (
    echo.
    echo Something went wrong starting the server.
    pause
)
