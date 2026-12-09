@echo off
setlocal
if not exist bin (
    call build.bat
    if %ERRORLEVEL% NEQ 0 exit /b %ERRORLEVEL%
)
echo Starting AR Computer Explorer Java 21 Backend Server on http://localhost:3000 ...
if exist "lib\*" (
    java -Xmx1024m -cp "bin;lib/*" com.arcomputer.Main --server
) else (
    java -Xmx1024m -cp "bin" com.arcomputer.Main --server
)
