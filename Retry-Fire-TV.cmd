@echo off
cd /d "%~dp0"
title NeedleDrop - Retry TV connection
"C:\Program Files\nodejs\node.exe" install-tv.cjs --retry
pause
