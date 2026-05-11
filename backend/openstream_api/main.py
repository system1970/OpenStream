from __future__ import annotations

import json

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

import base64

from .models import AudioEndMessage, AudioMessage, AudioPcm16Message, FrameMessage, TranscriptMessage
from .speech import SpeechTranscriber, create_speech_transcriber
from .vision import LFMVisionGrounder, VisionGrounder

app = FastAPI(title="OpenStream API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

speech_transcriber: SpeechTranscriber = create_speech_transcriber()
vision_grounder: VisionGrounder = LFMVisionGrounder()


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "openstream-api"}


@app.websocket("/ws/captions")
async def captions(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            payload = await websocket.receive_text()
            if '"type":"audio"' in payload or '"type": "audio"' in payload:
                audio = AudioMessage.model_validate_json(payload)
                for event in await speech_transcriber.transcribe_audio(audio.samples, audio.sampleRate):
                    await websocket.send_text(event.model_dump_json())
                for event in speech_transcriber.drain_debug_events():
                    await websocket.send_text(event.model_dump_json())
            elif '"type":"audio_pcm16"' in payload or '"type": "audio_pcm16"' in payload:
                audio = AudioPcm16Message.model_validate_json(payload)
                pcm = base64.b64decode(audio.data)
                for event in await speech_transcriber.transcribe_pcm16_audio(pcm, audio.sampleRate, audio.rms):
                    await websocket.send_text(event.model_dump_json())
                for event in speech_transcriber.drain_debug_events():
                    await websocket.send_text(event.model_dump_json())
            elif '"type":"audio_end"' in payload or '"type": "audio_end"' in payload:
                AudioEndMessage.model_validate_json(payload)
                await speech_transcriber.end_audio_stream()
                for event in speech_transcriber.drain_debug_events():
                    await websocket.send_text(event.model_dump_json())
            else:
                message = TranscriptMessage.model_validate_json(payload)
                event = await speech_transcriber.transcribe_text(message.text)
                await websocket.send_text(event.model_dump_json())
    except WebSocketDisconnect:
        return
    except Exception as exc:
        await websocket.send_text(json.dumps({"error": str(exc)}))
        await websocket.close(code=1011)


@app.websocket("/ws/vision")
async def vision(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            payload = await websocket.receive_text()
            message = FrameMessage.model_validate_json(payload)
            event = await vision_grounder.locate_subjects(message)
            await websocket.send_text(event.model_dump_json())
    except WebSocketDisconnect:
        return
    except Exception as exc:
        await websocket.send_text(json.dumps({"error": str(exc)}))
        await websocket.close(code=1011)
