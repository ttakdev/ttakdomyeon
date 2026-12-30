@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ============================================================
echo  Ttakdomyeon v1.0.1 - Android AAB Build
echo  com.ttakdomyeon.app / versionCode 2 / versionName 1.0.1
echo ============================================================
echo.

REM 0) Check Node / npm
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js 20+ is required. Install LTS from https://nodejs.org
    goto :fail
)
where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH.
    goto :fail
)
node -v
call npm -v

REM 1) Detect Android SDK (default Android Studio path)
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_SDK_ROOT if defined ANDROID_HOME set "ANDROID_SDK_ROOT=%ANDROID_HOME%"

REM 2) Detect Java (prefer JAVA_HOME, then Android Studio bundled JDK)
if not defined JAVA_HOME if exist "C:\Program Files\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
where java >nul 2>nul
if errorlevel 1 (
    echo [WARN] java was not found in PATH.
    echo        Install Android Studio or set JAVA_HOME to JDK 21.
    echo        Example: C:\Program Files\Android\Android Studio\jbr
    echo.
) else (
    java -version
    echo.
)

REM 3) Install dependencies if missing, then build web + sync Capacitor
if not exist "node_modules" (
    echo [1/4] npm ci ...
    call npm ci
    if errorlevel 1 (
        echo [ERROR] npm ci failed.
        goto :fail
    )
)

echo [1/4] npm run build ...
call npm run build
if errorlevel 1 (
    echo [ERROR] Web build failed.
    goto :fail
)

echo [2/4] npx cap sync android ...
call npx cap sync android
if errorlevel 1 (
    echo [ERROR] Capacitor sync failed.
    goto :fail
)

REM 4) Write android\local.properties if missing
if exist "android\local.properties" goto :local_props_ok
if not defined ANDROID_HOME goto :local_props_ok
set "SDK_DIR=%ANDROID_HOME:\=/%"
> "android\local.properties" echo sdk.dir=%SDK_DIR%
echo [INFO] Created android\local.properties: %SDK_DIR%
:local_props_ok

REM 5) Check signing config
if exist "android\keystore.properties" (
    echo [INFO] Using android\keystore.properties for release signing.
) else (
    echo.
    echo [NOTICE] android\keystore.properties not found. Building unsigned release AAB.
    echo          Copy android\keystore.properties.example to android\keystore.properties to sign.
    echo.
)

echo [3/4] gradlew.bat bundleRelease ...
pushd android
call gradlew.bat bundleRelease
if errorlevel 1 (
    popd
    echo [ERROR] Gradle bundleRelease failed. Check the error log above.
    goto :fail
)
popd

echo.
echo [4/4] DONE!
echo   AAB: android\app\build\outputs\bundle\release\app-release.aab
if exist "android\app\build\outputs\bundle\release\app-release.aab" (
    for %%A in ("android\app\build\outputs\bundle\release\app-release.aab") do echo   Size: %%~zA bytes
)
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
