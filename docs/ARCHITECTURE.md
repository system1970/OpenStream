# Architecture

OpenStream is split into a browser rendering surface and local model services.

## Frontend

The frontend owns the OBS-facing stage:

- Captures webcam or video file input.
- Draws video through a WebGL shader program.
- Draws captions, word-trigger overlays, bbox debug guides, and controls.
- Sends audio chunks to `/ws/captions`.
- Sends downsampled frame images to `/ws/vision`.

All visible livestream output is rendered into a fixed `1920x1080` stage. The page preview scales responsively, but the canvas coordinate system stays stable for OBS.

## Backend

The backend is a FastAPI app with two WebSocket endpoints:

- `/ws/captions`: accepts audio or development transcript events and emits `CaptionEvent`.
- `/ws/vision`: accepts sampled frame payloads and emits `VisionGroundingEvent`.

Model-specific code lives behind interfaces:

- `SpeechTranscriber` for Moonshine and future STT engines.
- `VisionGrounder` for LFM2.5-VL-450M and future local runtimes.

## Presets

Presets are JSON files that describe scene size, shader, caption styling, overlay rules, and model rates. They are designed to be shared in issues, examples, and streams without requiring code changes.
