# Contributing

Thanks for helping build OpenStream.

## Development Principles

- Keep OBS output stable: avoid layout shifts in the stage canvas.
- Keep model integrations behind interfaces so contributors can swap runtimes.
- Prefer deterministic unit tests for caption, overlay, shader registry, and bbox layout logic.
- Avoid committing generated model weights, private videos, or personal assets.

## Local Workflow

Frontend:

```bash
cd frontend
npm install
npm run test
npm run dev
```

Backend:

```bash
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
pytest
uvicorn openstream_api.main:app --reload --port 8710
```

## Good First Issues

- Add a new shader to the shader registry.
- Add caption presets for common livestream formats.
- Improve the Moonshine streaming adapter.
- Add an LFM2.5-VL runtime implementation using ONNX, MLX, or another local backend.
- Add golden-frame tests for new shaders.
