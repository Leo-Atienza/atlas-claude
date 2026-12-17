@echo off
rem env-safe — inspect an env file without printing values. Thin shim over scripts\env-safe.js (ATLAS v10.25).
node "%USERPROFILE%\.claude\scripts\env-safe.js" %*
