# Architecture

OpenStream is split into a browser rendering surface and local model services.

## Frontend

The frontend owns the OBS-facing stage:

- Captures webcam or video file input.
- Draws video through a WebGL shader program.
- Draws captions, word-trigger overlays, bbox debug guides, recording state, and controls.
- Sends microphone PCM chunks to `/ws/captions` when live transcription is enabled.
- Sends downsampled frame images to `/ws/vision`.
- Records the composed canvas plus microphone audio to a local WebM file.

All visible livestream output is rendered into a fixed `1920x1080` stage. The page preview scales responsively, but the canvas coordinate system stays stable for OBS.

## Backend

The backend is a FastAPI app with two WebSocket endpoints:

- `/ws/captions`: accepts audio, development transcript events, and Gemini Live control messages; emits `CaptionEvent` and provider debug events.
- `/ws/vision`: accepts sampled frame payloads and prompt/config updates; emits `VisionGroundingEvent` with latency, fallback, request ID, prompt hash, and response preview fields.

Model-specific code lives behind interfaces:

- `SpeechTranscriber` for Moonshine and future local STT engines.
- `VisionGrounder` for LFM2.5-VL through llama.cpp-compatible OpenAI endpoints and future local runtimes.

Gemini Live is treated as a realtime caption provider. It is controlled separately from caption visibility so creators can pause microphone streaming without changing the caption layer.

LFM grounding is treated as layout intelligence. The default prompt asks for the visible face bounding box, and the frontend can pause model calls, hide box rendering, edit the prompt, or manually trigger a run.

## Presets

Presets are JSON files that describe scene size, shader, caption styling, overlay rules, and model rates. They are designed to be shared in issues, examples, and streams without requiring code changes.
