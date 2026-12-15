@echo off
setlocal
cd /d "%~dp0"
echo === Building KeyStrike Android APK ===
call npm.cmd run build
if errorlevel 1 exit /b 1
call npx.cmd cap sync android
if errorlevel 1 exit /b 1

set "TOOLS=%LOCALAPPDATA%\KeyStrike-Android-Tools"
set "JAVA_HOME=%TOOLS%\jdk"
set "ANDROID_HOME=%TOOLS%\sdk"
set "ANDROID_SDK_ROOT=%TOOLS%\sdk"
set "GRADLE_USER_HOME=%TOOLS%\gradle-home"
set "PATH=%JAVA_HOME%\bin;%PATH%"

pushd android
call gradlew.bat assembleDebug --no-daemon
set "ERR=%errorlevel%"
popd
if not "%ERR%"=="0" exit /b %ERR%

copy /Y "android\app\build\outputs\apk\debug\app-debug.apk" "KeyStrike.apk" >nul
echo.
echo === Done! Ready at: %~dp0KeyStrike.apk ===
pause
