@echo off
cd /d "%~dp0"
title NeedleDrop - Fire TV setup
"C:\Program Files\nodejs\node.exe" install-tv.cjs
pause
