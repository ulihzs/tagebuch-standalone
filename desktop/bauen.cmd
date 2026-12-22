@echo off
rem Baut die portable Desktop-Version (Windows + Linux). Voraussetzung: Node.js (nodejs.org).
cd /d "%~dp0"
if exist resources rmdir /s /q resources
xcopy "..\app" "resources\" /e /i /q /y >nul
del /q "resources\sw.js" 2>nul
call npx -y @neutralinojs/neu update || goto :fehler
call npx -y @neutralinojs/neu build --release || goto :fehler
echo.
echo Fertig. Die portablen Programme liegen im Ordner "dist\tagebuch".
pause
exit /b 0
:fehler
echo.
echo Fehler beim Bauen - siehe Meldungen oben.
pause
exit /b 1
