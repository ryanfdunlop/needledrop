@echo off
cd /d "%~dp0"
title NeedleDrop - Fire TV artwork update
"C:\Program Files\nodejs\node.exe" update-art.cjs
pause
