@echo off
cd /d "%~dp0"
start "PaperShore" cmd /k py -3 -m http.server 8000 --bind 127.0.0.1
start "" "http://127.0.0.1:8000/"
