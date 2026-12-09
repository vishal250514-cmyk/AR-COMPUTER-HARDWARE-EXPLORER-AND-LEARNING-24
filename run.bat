@echo off
setlocal
if not exist bin (
    call build.bat
    if %ERRORLEVEL% NEQ 0 exit /b %ERRORLEVEL%
)
echo Launching AR Computer Explorer...
if exist "lib\*" (
    java -Xmx1024m -cp "bin;lib/*" com.arcomputer.Main
) else (
    java -Xmx1024m -cp "bin" com.arcomputer.Main
)
