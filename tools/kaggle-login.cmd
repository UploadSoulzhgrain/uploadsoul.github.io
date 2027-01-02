@echo off
setlocal
set "CLI=%~dp0..\..\tmp\kaggle-cli\Scripts\kaggle.exe"
if not exist "%CLI%" (
  echo Prepare the isolated Kaggle CLI first. See docs\twin-engine.md
  pause
  exit /b 1
)
if /i "%~1"=="--check" (
  "%CLI%" --version
  exit /b
)
echo Please authorize the official Kaggle CLI in your browser.
echo Do not paste credentials into this window or a chat.
"%CLI%" auth login
if errorlevel 1 (
  echo Sign-in was not completed. You can run this file again.
  pause
  exit /b 1
)
echo Kaggle sign-in complete. No notebook or files have been uploaded.
pause
