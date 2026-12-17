@echo off
rem crun — run a chatty command, archive the full output, print a local-LLM digest.
rem Thin shim over scripts\crun.js (ATLAS v10.16) for cmd.exe / PowerShell.
node "%USERPROFILE%\.claude\scripts\crun.js" %*
