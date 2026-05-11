$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

Push-Location (Join-Path $Root "backend")
.\.venv\Scripts\python.exe -m pytest
Pop-Location

Push-Location (Join-Path $Root "frontend")
bun run test
bun run build
Pop-Location

