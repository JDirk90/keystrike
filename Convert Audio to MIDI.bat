@echo off
title KeyStrike — Audio to MIDI Converter
cd /d "%~dp0"

set "VENV_PY=%~dp0midi-converter\.venv\Scripts\python.exe"
set "CONVERTER=%~dp0midi-converter\convert.py"
set "OUT_DIR=%~dp0Converted Songs"

if not exist "%VENV_PY%" (
    echo ============================================================
    echo   First-time setup: Creating converter environment...
    echo ============================================================
    python -m uv venv --python 3.11 "%~dp0midi-converter\.venv"
    python -m uv pip install --python "%VENV_PY%" torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
    python -m uv pip install --python "%VENV_PY%" -r "%~dp0midi-converter\requirements.txt"
    if errorlevel 1 (
        echo.
        echo Setup failed. Please check your internet connection and try again.
        pause
        exit /b 1
    )
)

echo ============================================================
echo   KeyStrike — Local Audio to MIDI Converter
echo ============================================================
echo.

if "%~1"=="" (
    echo Opening file picker — choose one or more solo piano MP3/WAV/M4A files...
    for /f "usebackq delims=" %%f in (`powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Select Piano Audio Files to Convert to MIDI'; $d.Filter = 'Audio Files|*.mp3;*.wav;*.m4a;*.flac;*.ogg;*.aac;*.mp4;*.webm|All Files|*.*'; $d.Multiselect = $true; if ($d.ShowDialog() -eq 'OK') { $d.FileNames }"`) do (
        "%VENV_PY%" "%CONVERTER%" "%%f" -o "%OUT_DIR%"
    )
) else (
    "%VENV_PY%" "%CONVERTER%" %* -o "%OUT_DIR%"
)

echo.
if exist "%OUT_DIR%" (
    echo Opening "Converted Songs" folder...
    start "" "%OUT_DIR%"
)
echo.
echo Tip: Next, open KeyStrike on your tablet (or PC) and import the .mid file!
echo.
pause
