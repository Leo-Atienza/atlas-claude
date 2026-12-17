# code-mode-run.ps1 - start an interactive Claude Code session in Code Mode for one task.
#
# Desktop-app sessions can't run Code Mode themselves, so they hand a task to this script
# through the Terminal panel (mcp__terminal__run_in_terminal), wait for the result file,
# read it, and close the tab. Rules: skills/RULES-CODE-MODE.md.
#
# Usage (typed literally by run_in_terminal, cwd = the session's folder):
#   & "$HOME\.claude\scripts\code-mode-run.ps1" 'C:\tmp\claude-scratchpad\code-mode\task-<stamp>.md' '<work folder>'
#
# The worker writes its final report to the same path with .result.md in place of .md.

param(
    [Parameter(Mandatory = $true)][string]$TaskFile,
    [Parameter(Mandatory = $true)][string]$WorkDir
)

$ErrorActionPreference = 'Stop'

# Step 1: validate the brief and the work folder before starting a model.
if (-not (Test-Path -LiteralPath $TaskFile -PathType Leaf)) { throw "Task file not found: $TaskFile" }
if (-not (Test-Path -LiteralPath $WorkDir -PathType Container)) { throw "Work folder not found: $WorkDir" }
$taskPath   = (Resolve-Path -LiteralPath $TaskFile).Path
$resultPath = [IO.Path]::ChangeExtension($taskPath, '.result.md')
if (Test-Path -LiteralPath $resultPath) { throw "Result file already exists (task name reused?): $resultPath" }
# Step 2: a short prompt with no quotes inside, so PowerShell passes it as one argument intact.
$prompt = "You are a Code Mode worker started by a Claude desktop session. Do not hand this task off again. " +
          "Read the task brief in $taskPath and carry it out in this folder. " +
          "When you are done, or if you cannot finish, use the Write tool to save your complete final report to $resultPath " +
          "(what you did, what you found, files you changed, and what you could not verify). Write that file last."

# Step 3: the Terminal tool only opens tabs in the desktop session's main folder, so move to the real one.
# Code Mode and the worker marker are set for this run only and cleared afterwards, so a later `claude`
# typed in the same tab is a normal session.
Push-Location -LiteralPath $WorkDir
try {
    $env:CLAUDE_CODE_EXPERIMENTAL_CODE_MODE = '1'
    $env:ATLAS_CODE_MODE_WORKER = '1'
    # Step 4: run interactively (Code Mode does not work with -p). The brief folder is already in
    # permissions.additionalDirectories (settings.json); --add-dir would ask the user to trust it on every run.
    & claude -- $prompt
}
finally {
    Remove-Item Env:CLAUDE_CODE_EXPERIMENTAL_CODE_MODE, Env:ATLAS_CODE_MODE_WORKER -ErrorAction SilentlyContinue
    Pop-Location
}
