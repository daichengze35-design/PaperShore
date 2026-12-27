@echo off
rem The Python worker enforces a Windows Job Object CPU and memory limit.
setlocal
py -3 -E -s -B "%~dp0deploy\reader.py" %*
exit /b %errorlevel%
