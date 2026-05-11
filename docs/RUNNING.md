# Running OpenStream

Use the single-terminal native launcher for local development on Windows:

```powershell
cd "C:\Users\pracu\OneDrive\Desktop\2026\Liquid AI Projects\OpenStream"
Copy-Item .env.example .env.local
notepad .env.local
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
```

This starts all services in the current terminal and stops them together on `Ctrl+C`:

- `lfm`: llama.cpp server for LFM2.5-VL.
- `api`: FastAPI backend for Gemini/Moonshine and LFM calls.
- `web`: Vite/Bun web app.

The launcher installs missing project dependencies, but it expects these system commands to exist:

- `bun`
- `python`
- `llama-server`

## Common Commands

Run with Gemini Live captions:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1 -SttProvider gemini
```

Run without LFM:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1 -SkipLfm
```

Use the 1.6B Q8 LFM model:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1 -LfmHf "LiquidAI/LFM2.5-VL-1.6B-GGUF:Q8_0" -LfmPort 8000
```

Skip dependency checks after the first successful run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1 -SkipInstall
```

Run tests:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\test.ps1
```

The older `scripts/start.ps1` launcher is kept as a fallback if you prefer separate terminal windows for each service.

## Why Not Docker First?

Docker is useful for packaging server services, but OpenStream's first workflow depends on:

- Browser camera and microphone permissions.
- Local OBS Browser Source capture.
- Local llama.cpp acceleration and downloaded GGUF model cache.

On Windows, Docker adds friction around webcam/mic access and GPU/runtime configuration. The native launcher keeps the creator workflow reliable. Docker packaging can still be added later for backend-only deployment.
