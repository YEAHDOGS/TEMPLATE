@echo off
rem DOGS app setup (see start.js). Double-click it, or run .\start in a fresh copy of the template.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 or newer from https://nodejs.org, then run this again. & pause & exit /b 1)
rem One line on purpose: setup deletes this file while it runs, and cmd reads batch files line by line.
(node start.js %* & pause & exit /b)
