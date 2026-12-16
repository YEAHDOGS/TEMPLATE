@echo off
rem DOGS app setup (see start.js). Double-click it, or run .\start in a fresh copy of the template.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer from https://nodejs.org, then run this again. & pause & exit /b 1)
rem Setup deletes this file while it runs. (goto) ends the script first; the rest of the line is already in memory.
(goto) 2>nul & node start.js %* & pause
