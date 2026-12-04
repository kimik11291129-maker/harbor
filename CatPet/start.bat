@echo off
title CatPet 3200
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist models\hand_landmarker.task call npm run models
if not defined CATPET_NO_BROWSER start "" cmd /c "timeout /t 2 >nul & start http://localhost:3200/"
call npm start
pause
