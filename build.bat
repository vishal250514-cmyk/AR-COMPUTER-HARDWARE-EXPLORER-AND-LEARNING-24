@echo off
setlocal enabledelayedexpansion
echo ============================================
echo   AR COMPUTER EXPLORER - BUILD SCRIPT
echo ============================================

if not exist bin mkdir bin
if not exist data mkdir data

if exist sources.txt del sources.txt
powershell -NoProfile -Command "Get-ChildItem -Recurse -Filter *.java src | ForEach-Object { '\"' + $_.FullName.Replace('\','/') + '\"' } | Set-Content -Encoding ASCII sources.txt"
if exist "lib\*" (
    javac -encoding UTF-8 -d bin -cp "lib/*" @sources.txt
) else (
    javac -encoding UTF-8 -d bin @sources.txt
)
set ERR=%ERRORLEVEL%
del sources.txt

if %ERR% NEQ 0 (
    echo [ERROR] Compilation failed!
    exit /b %ERR%
)

echo [SUCCESS] Build completed into bin\
