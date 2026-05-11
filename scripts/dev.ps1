param(
  [ValidateSet("gemini", "moonshine", "dev")]
  [string]$SttProvider = "",
  [string]$GeminiApiKey = "",
  [string]$LfmHf = "",
  [int]$LfmPort = 0,
  [switch]$SkipLfm,
  [switch]$NoBrowser,
  [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$EnvFile = Join-Path $Root ".env.local"
$ExampleEnvFile = Join-Path $Root ".env.example"
$LogDir = Join-Path $Root ".openstream-run"
$Processes = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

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

function Start-ManagedProcess {
  param(
    [string]$Name,
    [string]$WorkingDirectory,
    [string]$FilePath,
    [string[]]$Arguments,
    [hashtable]$Environment = @{}
  )

  $stdoutPath = Join-Path $LogDir "$Name.out.log"
  $stderrPath = Join-Path $LogDir "$Name.err.log"
  Remove-Item -Path $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue

  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $FilePath
  $startInfo.Arguments = ($Arguments | ForEach-Object { Quote-ProcessArgument $_ }) -join " "
  $startInfo.WorkingDirectory = $WorkingDirectory
  $startInfo.UseShellExecute = $false
  $startInfo.RedirectStandardOutput = $false
  $startInfo.RedirectStandardError = $false
  $startInfo.Environment["PYTHONUNBUFFERED"] = "1"
  foreach ($key in $Environment.Keys) {
    $startInfo.Environment[$key] = [string]$Environment[$key]
  }

  $process = New-Object System.Diagnostics.Process
  $process.StartInfo = $startInfo
  $process.EnableRaisingEvents = $true
  [void]$process.Start()
  $Processes.Add($process)

  Start-Job -Name "openstream-log-$Name" -ScriptBlock {
    param($ProcessId, $Name)
    while (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
      Start-Sleep -Milliseconds 500
    }
    Write-Output "[$Name] exited"
  } -ArgumentList $process.Id, $Name | Out-Null

  Write-Host "[$Name] started pid=$($process.Id)"
}

function Quote-ProcessArgument {
  param([string]$Value)
  if ($null -eq $Value) {
    return '""'
  }
  if ($Value -notmatch '[\s"]') {
    return $Value
  }
  return '"' + ($Value -replace '"', '\"') + '"'
}

function Stop-All {
  Write-Host ""
  Write-Host "Stopping OpenStream processes..."
  foreach ($process in $Processes) {
    if (!$process.HasExited) {
      try {
        Stop-Process -Id $process.Id -Force -ErrorAction Stop
        Write-Host "Stopped pid=$($process.Id)"
      } catch {
        Write-Warning "Failed to stop pid=$($process.Id): $($_.Exception.Message)"
      }
    }
  }
}

try {
  if (!(Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir | Out-Null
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
    throw "GEMINI_API_KEY is not set. Add it to .env.local or run: .\scripts\dev.ps1 -GeminiApiKey YOUR_KEY"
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

  if (!$SkipInstall) {
    Write-Host "Installing backend package..."
    Push-Location $BackendDir
    .\.venv\Scripts\python.exe -m pip install -e ".[dev,moonshine]"
    Pop-Location

    Write-Host "Installing frontend package..."
    Push-Location $FrontendDir
    bun install
    Pop-Location
  }

  if (!$SkipLfm) {
    Start-ManagedProcess `
      -Name "lfm" `
      -WorkingDirectory $Root `
      -FilePath "llama-server" `
      -Arguments @("-hf", $lfmHfValue, "--port", "$lfmPortValue", "-c", "$lfmContext", "-ngl", "$lfmGpuLayers")
  }

  Start-ManagedProcess `
    -Name "api" `
    -WorkingDirectory $BackendDir `
    -FilePath (Join-Path $BackendDir ".venv\Scripts\python.exe") `
    -Arguments @("-m", "uvicorn", "openstream_api.main:app", "--reload", "--port", "8710") `
    -Environment @{
      "OPENSTREAM_LFM_BASE_URL" = $env:OPENSTREAM_LFM_BASE_URL
      "OPENSTREAM_LFM_MODEL" = $env:OPENSTREAM_LFM_MODEL
      "OPENSTREAM_STT_PROVIDER" = $env:OPENSTREAM_STT_PROVIDER
      "GEMINI_API_KEY" = $env:GEMINI_API_KEY
      "OPENSTREAM_GEMINI_LIVE_MODEL" = $env:OPENSTREAM_GEMINI_LIVE_MODEL
    }

  Start-ManagedProcess `
    -Name "web" `
    -WorkingDirectory $FrontendDir `
    -FilePath "bun" `
    -Arguments @("run", "dev")

  if (!$NoBrowser) {
    Start-Sleep -Seconds 2
    Start-Process "http://localhost:5173"
  }

  Write-Host ""
  Write-Host "OpenStream is running in this terminal."
  Write-Host "App: http://localhost:5173"
  Write-Host "OBS: http://localhost:5173/?obs=1"
  Write-Host "Press Ctrl+C to stop all services."
  Write-Host ""

  while ($true) {
    foreach ($process in $Processes) {
      if ($process.HasExited) {
        throw "A service exited unexpectedly: pid=$($process.Id)"
      }
    }
    Start-Sleep -Seconds 1
  }
} finally {
  Stop-All
  Get-Job -Name "openstream-log-*" -ErrorAction SilentlyContinue | Remove-Job -Force
}
