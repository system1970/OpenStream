param(
  [ValidateSet("gemini", "moonshine", "dev")]
  [string]$SttProvider = "",
  [string]$GeminiApiKey = "",
  [string]$LfmHf = "",
  [int]$LfmPort = 0,
  [switch]$SkipLfm,
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$EnvFile = Join-Path $Root ".env.local"
$ExampleEnvFile = Join-Path $Root ".env.example"

function Import-EnvFile {
  param([string]$Path)
  if (!(Test-Path $Path)) {
    return
  }

  Get-Content $Path | ForEach-Object {
    $line = $_.Trim()
    if (!$line -or $line.StartsWith("#") -or !$line.Contains("=")) {
      return
    }
    $parts = $line.Split("=", 2)
    $name = $parts[0].Trim()
    $value = $parts[1].Trim().Trim('"').Trim("'")
    if ($name) {
      Set-Item -Path "Env:$name" -Value $value
    }
  }
}

function Require-Command {
  param([string]$Name, [string]$InstallHint)
  if (!(Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Missing command '$Name'. $InstallHint"
  }
}

function Start-NamedTerminal {
  param(
    [string]$Title,
    [string]$ScriptPath
  )

  Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-File", $ScriptPath)
}

function Write-ServiceScript {
  param(
    [string]$Name,
    [string]$Content
  )

  $RunDir = Join-Path $Root ".openstream-run"
  if (!(Test-Path $RunDir)) {
    New-Item -ItemType Directory -Path $RunDir | Out-Null
  }

  $Path = Join-Path $RunDir $Name
  Set-Content -Path $Path -Value $Content -Encoding UTF8
  return $Path
}

function Escape-SingleQuoted {
  param([string]$Value)
  return ($Value -replace "'", "''")
}

Import-EnvFile $EnvFile

if (!$SttProvider) {
  $SttProvider = if ($env:OPENSTREAM_STT_PROVIDER) { $env:OPENSTREAM_STT_PROVIDER } else { "gemini" }
}

if ($GeminiApiKey) {
  $env:GEMINI_API_KEY = $GeminiApiKey
}

if ($LfmHf) {
  $env:OPENSTREAM_LFM_HF = $LfmHf
}

$lfmHfValue = if ($env:OPENSTREAM_LFM_HF) { $env:OPENSTREAM_LFM_HF } else { "LiquidAI/LFM2.5-VL-450M-GGUF:Q4_0" }
$lfmPortValue = if ($LfmPort -gt 0) { $LfmPort } elseif ($env:OPENSTREAM_LFM_PORT) { [int]$env:OPENSTREAM_LFM_PORT } else { 8000 }
$lfmContext = if ($env:OPENSTREAM_LFM_CONTEXT) { [int]$env:OPENSTREAM_LFM_CONTEXT } else { 2048 }
$lfmGpuLayers = if ($env:OPENSTREAM_LFM_GPU_LAYERS) { [int]$env:OPENSTREAM_LFM_GPU_LAYERS } else { 99 }

$env:OPENSTREAM_STT_PROVIDER = $SttProvider
$env:OPENSTREAM_LFM_BASE_URL = if ($env:OPENSTREAM_LFM_BASE_URL) { $env:OPENSTREAM_LFM_BASE_URL } else { "http://localhost:$lfmPortValue/v1" }
$env:OPENSTREAM_LFM_MODEL = if ($env:OPENSTREAM_LFM_MODEL) { $env:OPENSTREAM_LFM_MODEL } else { "LFM2.5-VL-450M-GGUF" }
$env:OPENSTREAM_GEMINI_LIVE_MODEL = if ($env:OPENSTREAM_GEMINI_LIVE_MODEL) { $env:OPENSTREAM_GEMINI_LIVE_MODEL } else { "gemini-3.1-flash-live-preview" }

if ($SttProvider -eq "gemini" -and !$env:GEMINI_API_KEY) {
  if (!(Test-Path $EnvFile) -and (Test-Path $ExampleEnvFile)) {
    Copy-Item $ExampleEnvFile $EnvFile
  }
  throw "GEMINI_API_KEY is not set. Add it to .env.local or run: .\scripts\start.ps1 -GeminiApiKey YOUR_KEY"
}

Require-Command "bun" "Install Bun from https://bun.sh or switch frontend scripts to npm."
Require-Command "python" "Install Python 3.11+."
if (!$SkipLfm) {
  Require-Command "llama-server" "Install llama.cpp, for example: winget install ggml.llamacpp"
}

if (!(Test-Path (Join-Path $BackendDir ".venv\Scripts\python.exe"))) {
  Write-Host "Creating backend virtual environment..."
  Push-Location $BackendDir
  python -m venv .venv
  Pop-Location
}

Write-Host "Installing backend package..."
Push-Location $BackendDir
.\.venv\Scripts\python.exe -m pip install -e ".[dev,moonshine]"
Pop-Location

Write-Host "Installing frontend package..."
Push-Location $FrontendDir
bun install
Pop-Location

if (!$SkipLfm) {
  $lfmScript = Write-ServiceScript -Name "lfm.ps1" -Content @"
`$Host.UI.RawUI.WindowTitle = 'OpenStream LFM'
Set-Location '$($Root | Escape-SingleQuoted)'
llama-server -hf '$($lfmHfValue | Escape-SingleQuoted)' --port $lfmPortValue -c $lfmContext -ngl $lfmGpuLayers
"@
  Start-NamedTerminal -Title "OpenStream LFM" -ScriptPath $lfmScript
}

$backendScript = Write-ServiceScript -Name "backend.ps1" -Content @"
`$Host.UI.RawUI.WindowTitle = 'OpenStream API'
Set-Location '$($BackendDir | Escape-SingleQuoted)'
`$env:OPENSTREAM_LFM_BASE_URL = '$($env:OPENSTREAM_LFM_BASE_URL | Escape-SingleQuoted)'
`$env:OPENSTREAM_LFM_MODEL = '$($env:OPENSTREAM_LFM_MODEL | Escape-SingleQuoted)'
`$env:OPENSTREAM_STT_PROVIDER = '$($env:OPENSTREAM_STT_PROVIDER | Escape-SingleQuoted)'
`$env:GEMINI_API_KEY = '$($env:GEMINI_API_KEY | Escape-SingleQuoted)'
`$env:OPENSTREAM_GEMINI_LIVE_MODEL = '$($env:OPENSTREAM_GEMINI_LIVE_MODEL | Escape-SingleQuoted)'
& '.\.venv\Scripts\Activate.ps1'
uvicorn openstream_api.main:app --reload --port 8710
"@
Start-NamedTerminal -Title "OpenStream API" -ScriptPath $backendScript

$frontendScript = Write-ServiceScript -Name "frontend.ps1" -Content @"
`$Host.UI.RawUI.WindowTitle = 'OpenStream Frontend'
Set-Location '$($FrontendDir | Escape-SingleQuoted)'
bun run dev
"@
Start-NamedTerminal -Title "OpenStream Frontend" -ScriptPath $frontendScript

if (!$NoBrowser) {
  Start-Sleep -Seconds 2
  Start-Process "http://localhost:5173"
}

Write-Host ""
Write-Host "OpenStream is starting."
Write-Host "App: http://localhost:5173"
Write-Host "OBS: http://localhost:5173/?obs=1"
Write-Host ""
Write-Host "Config: .env.local"
