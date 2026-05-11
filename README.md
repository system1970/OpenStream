# OpenStream

OpenStream is an OBS-ready creator tool for local video processing, captions, recording, and subject-aware overlays. It accepts a webcam or video file, renders the output to a browser source, records the composed feed, and uses Liquid AI models for vision-aware layout.

The first public build focuses on a tight livestreaming loop:

- Webcam or local video file input.
- WebGL shader pipeline with a greyscale ordered-dither shader as the default.
- Privacy-forward shader presets that obscure identity while preserving motion.
- Local recording with pause/resume/save for the composed canvas and microphone audio.
- Live caption stream over WebSocket, with Gemini Live and Moonshine adapter paths.
- Caption styling controls for font, sizing, placement, stroke, and safe areas.
- Word-trigger overlays that can replace or augment phrases with text and images.
- LFM2.5-VL face grounding to place/draw overlays around the creator without covering the main subject.

## Quick Start

Prerequisites:

- Bun
- Python 3.11+
- llama.cpp `llama-server`
- OBS Studio for capture

Copy the environment template and add your Gemini key:

```powershell
cd OpenStream
Copy-Item .env.example .env.local
notepad .env.local
```

Start everything:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
```

Open `http://localhost:5173` and add it to OBS as a Browser Source. For a clean OBS output, use `http://localhost:5173/?obs=1`.

More launcher options live in `docs/RUNNING.md`.

## Features

- **Input:** browser webcam capture, including phone-as-webcam tools like Camo, plus local video files.
- **Shaders:** Greyscale Dither, Mosaic Halftone, Silhouette Noise, and Passthrough.
- **Captions:** Gemini Live or Moonshine-backed transcription, with separate toggles for sending mic audio and rendering captions.
- **LFM grounding:** llama.cpp-compatible LFM2.5-VL endpoint with editable prompt, pause/resume, manual run, latency/debug output, and optional box rendering.
- **Recording:** browser-local WebM recording of the composed shader/caption/overlay output plus microphone audio.
- **Word overlays:** saying `codex` or `claude` can trigger branded image overlays from `frontend/public/assets`.

## Model Backends

Speech-to-text is exposed through a `SpeechTranscriber` interface. Install the Moonshine extra to run the real local model:

```bash
cd backend
pip install -e ".[dev,moonshine]"
```

OpenStream uses `moonshine_voice.get_model_for_language("en")`, `Transcriber`, and Moonshine's streaming API. If Moonshine is not installed, caption text entered in the dev panel still works so frontend contributors are not blocked.

Vision grounding is exposed through a `VisionGrounder` interface. OpenStream expects a llama.cpp-compatible OpenAI server for LFM2.5-VL:

```bash
python -m llama_cpp.server --model <lfm2.5-vl.gguf> --clip_model_path <vision-encoder.gguf> --chat_format llava-1-5
```

Then run the backend with:

```bash
$env:OPENSTREAM_LFM_BASE_URL="http://localhost:8000/v1"
$env:OPENSTREAM_LFM_MODEL="gpt-4-vision-preview"
uvicorn openstream_api.main:app --reload --port 8710
```

For faster iteration on laptops, use the smaller 450M Q4 model:

```bash
llama-server -hf LiquidAI/LFM2.5-VL-450M-GGUF:Q4_0 --port 8000 -c 2048 -ngl 99
```

If the server is unavailable, OpenStream falls back to a deterministic development bbox so the overlay layout stays testable. The UI shows LFM latency, fallback state, request ID, prompt hash, model name, and response/error previews in the debug panel. The interface expects Liquid-style normalized boxes:

```json
[{ "label": "face", "bbox": [0.32, 0.14, 0.67, 0.48], "confidence": 0.83 }]
```

## Gemini Live Captions

Moonshine remains available as the local STT path. To test Gemini Live captions:

```powershell
$env:OPENSTREAM_STT_PROVIDER="gemini"
$env:GEMINI_API_KEY="<your-api-key>"
$env:OPENSTREAM_GEMINI_LIVE_MODEL="gemini-3.1-flash-live-preview"
uvicorn openstream_api.main:app --reload --port 8710
```

Do not commit API keys. If a key is pasted into chat, rotate it after testing.

## Why LFM2.5-VL Belongs Here

OpenStream uses LFM2.5-VL-450M for layout intelligence: identify the person or subject in frame and place captions around them. Other useful creator workflows for the same model include automatic frame descriptions, thumbnail selection, scene-aware chapters, logo/product detection, safety checks before publishing, shot-change summaries, visual Q&A over footage, and accessibility metadata.

## Repository Layout

```text
OpenStream/
  assets/          Source visual assets used by overlays
  frontend/        React, Vite, WebGL renderer, caption/overlay controls
  backend/         FastAPI WebSocket services and model interfaces
  presets/         Shareable scene and overlay presets
  docs/            Architecture and contributor guidance
  scripts/         Windows launch and test scripts
```

## Contributing

OpenStream is intended to be extended by shader authors, livestreamers, designers, and model hackers. Start with `CONTRIBUTING.md` and `docs/ARCHITECTURE.md`.
