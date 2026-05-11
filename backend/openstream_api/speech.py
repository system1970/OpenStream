from __future__ import annotations

import asyncio
import base64
import json
import os
import time
import uuid
from asyncio import Queue, to_thread
from dataclasses import dataclass
from typing import Any, Protocol

import websockets

from .models import CaptionEvent, SpeechDebugEvent


class SpeechTranscriber(Protocol):
    async def transcribe_text(self, text: str) -> CaptionEvent:
        """Return a caption event from speech or development transcript input."""

    async def transcribe_audio(self, samples: list[float], sample_rate: int) -> list[CaptionEvent]:
        """Return zero or more caption events from a streaming audio chunk."""

    async def transcribe_pcm16_audio(self, pcm: bytes, sample_rate: int, rms: float | None = None) -> list[CaptionEvent]:
        """Return zero or more caption events from a compact PCM16 audio chunk."""

    async def end_audio_stream(self) -> None:
        """Signal end of the current speech segment."""

    def drain_debug_events(self) -> list[SpeechDebugEvent]:
        """Return transcriber debug events accumulated since the last drain."""


@dataclass
class DevelopmentTranscriber:
    caption_duration: float = 3.2

    async def transcribe_text(self, text: str) -> CaptionEvent:
        normalized = " ".join(text.split())
        return CaptionEvent(
            id=str(uuid.uuid4()),
            text=normalized,
            startTime=time.time(),
            duration=self.caption_duration,
            isFinal=True,
        )

    async def transcribe_audio(self, samples: list[float], sample_rate: int) -> list[CaptionEvent]:
        return []

    async def transcribe_pcm16_audio(self, pcm: bytes, sample_rate: int, rms: float | None = None) -> list[CaptionEvent]:
        return []

    async def end_audio_stream(self) -> None:
        return None

    def drain_debug_events(self) -> list[SpeechDebugEvent]:
        return []


class MoonshineTranscriber(DevelopmentTranscriber):
    """Moonshine Voice streaming adapter with deterministic fallback behavior."""

    def __init__(self, language: str = "en") -> None:
        super().__init__()
        self.language = language
        self.available = False
        self._stream: Any | None = None
        self._listener: Any | None = None
        self._events: Queue[CaptionEvent] = Queue()
        self._debug_events: Queue[SpeechDebugEvent] = Queue()

    def _initialize(self) -> None:
        try:
            from moonshine_voice import Transcriber, TranscriptEventListener, get_model_for_language
        except Exception:
            return

        model_path, model_arch = get_model_for_language(self.language)
        transcriber = Transcriber(model_path=model_path, model_arch=model_arch)
        stream = transcriber.create_stream(update_interval=0.35)

        outer = self

        class OpenStreamListener(TranscriptEventListener):  # type: ignore[misc, valid-type]
            def _emit(self, event: Any, is_final: bool) -> None:
                line = event.line
                text = " ".join(str(line.text).split())
                if not text:
                    return
                outer._events.put_nowait(
                    CaptionEvent(
                        id=str(getattr(line, "id", "")) or str(uuid.uuid4()),
                        text=text,
                        startTime=float(getattr(line, "start_time", time.time())),
                        duration=float(getattr(line, "duration", 2.0) or 2.0),
                        isFinal=is_final,
                    )
                )

            def on_line_started(self, event: Any) -> None:
                self._emit(event, False)

            def on_line_text_changed(self, event: Any) -> None:
                self._emit(event, False)

            def on_line_completed(self, event: Any) -> None:
                self._emit(event, True)

        self._listener = OpenStreamListener()
        stream.add_listener(self._listener)
        stream.start()
        self._stream = stream
        self.available = True

    async def transcribe_audio(self, samples: list[float], sample_rate: int) -> list[CaptionEvent]:
        if self._stream is None:
            await to_thread(self._initialize)

        if not self.available or self._stream is None:
            self._debug_events.put_nowait(SpeechDebugEvent(provider="moonshine", status="unavailable"))
            return []

        await to_thread(self._stream.add_audio, samples, sample_rate)
        events: list[CaptionEvent] = []
        while not self._events.empty():
            events.append(self._events.get_nowait())
        return events

    async def transcribe_pcm16_audio(self, pcm: bytes, sample_rate: int, rms: float | None = None) -> list[CaptionEvent]:
        samples = pcm16_to_float_samples(pcm)
        return await self.transcribe_audio(samples, sample_rate)

    async def end_audio_stream(self) -> None:
        return None

    def drain_debug_events(self) -> list[SpeechDebugEvent]:
        events: list[SpeechDebugEvent] = []
        while not self._debug_events.empty():
            events.append(self._debug_events.get_nowait())
        return events


class GeminiLiveTranscriber(DevelopmentTranscriber):
    """Gemini Live input transcription adapter."""

    def __init__(self) -> None:
        super().__init__(caption_duration=2.4)
        self.api_key = os.getenv("GEMINI_API_KEY", "")
        self.model = os.getenv("OPENSTREAM_GEMINI_LIVE_MODEL", "gemini-3.1-flash-live-preview")
        self.url = (
            "wss://generativelanguage.googleapis.com/ws/"
            "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
        )
        self._socket: Any | None = None
        self._receive_task: asyncio.Task[None] | None = None
        self._setup_complete: asyncio.Event | None = None
        self._events: Queue[CaptionEvent] = Queue()
        self._debug_events: Queue[SpeechDebugEvent] = Queue()
        self._last_text = ""
        self._chunks_sent = 0
        self._bytes_sent = 0
        self._transcripts_received = 0
        self._last_rms = 0.0

    async def transcribe_audio(self, samples: list[float], sample_rate: int) -> list[CaptionEvent]:
        pcm = float_samples_to_pcm16(samples, sample_rate, target_rate=16000)
        rms = audio_rms(samples)
        return await self.transcribe_pcm16_audio(pcm, 16000, rms)

    async def transcribe_pcm16_audio(self, pcm: bytes, sample_rate: int, rms: float | None = None) -> list[CaptionEvent]:
        started = time.perf_counter()
        if not self.api_key:
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="missing_api_key", model=self.model)
            )
            return []
        try:
            await self._ensure_session()
        except Exception as exc:
            self._socket = None
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="connect_error", detail=str(exc)[:260], model=self.model)
            )
            return []
        if self._socket is None:
            return []
        if self._setup_complete is None:
            return []
        try:
            await asyncio.wait_for(self._setup_complete.wait(), timeout=8.0)
        except asyncio.TimeoutError:
            self._socket = None
            self._setup_complete = None
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="setup_timeout", model=self.model)
            )
            return []

        if not pcm:
            return []
        self._last_rms = rms or 0.0
        try:
            await self._socket.send(
                json.dumps(
                    {
                        "realtimeInput": {
                            "audio": {
                                "data": base64.b64encode(pcm).decode("ascii"),
                                "mimeType": f"audio/pcm;rate={sample_rate}",
                            }
                        }
                    }
                )
            )
        except Exception as exc:
            self._socket = None
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="send_error", detail=str(exc)[:260], model=self.model)
            )
            return []

        self._chunks_sent += 1
        self._bytes_sent += len(pcm)
        self._debug_events.put_nowait(
            SpeechDebugEvent(
                provider="gemini",
                status="audio_sent",
                chunksSent=self._chunks_sent,
                bytesSent=self._bytes_sent,
                transcriptsReceived=self._transcripts_received,
                latencyMs=int((time.perf_counter() - started) * 1000),
                rms=self._last_rms,
                model=self.model,
            )
        )

        events: list[CaptionEvent] = []
        while not self._events.empty():
            events.append(self._events.get_nowait())
        return events

    async def end_audio_stream(self) -> None:
        if self._socket is None or self._setup_complete is None or not self._setup_complete.is_set():
            return
        try:
            await self._socket.send(json.dumps({"realtimeInput": {"audioStreamEnd": True}}))
            self._debug_events.put_nowait(
                SpeechDebugEvent(
                    provider="gemini",
                    status="audio_stream_end",
                    chunksSent=self._chunks_sent,
                    bytesSent=self._bytes_sent,
                    transcriptsReceived=self._transcripts_received,
                    rms=self._last_rms,
                    model=self.model,
                )
            )
        except Exception as exc:
            self._socket = None
            self._setup_complete = None
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="send_error", detail=str(exc)[:260], model=self.model)
            )

    async def _ensure_session(self) -> None:
        if self._socket is not None:
            return
        self._setup_complete = asyncio.Event()
        self._socket = await websockets.connect(f"{self.url}?key={self.api_key}", max_size=8_000_000)
        await self._socket.send(
            json.dumps(
                {
                    "setup": {
                        "model": f"models/{self.model}",
                        "generationConfig": {"responseModalities": ["AUDIO"]},
                        "inputAudioTranscription": {},
                        "systemInstruction": {
                            "parts": [
                                {
                                    "text": (
                                        "Transcribe the user's livestream speech accurately. "
                                        "Do not answer questions unless explicitly asked."
                                    )
                                }
                            ]
                        },
                    }
                }
            )
        )
        self._debug_events.put_nowait(
            SpeechDebugEvent(provider="gemini", status="connected", model=self.model)
        )
        self._receive_task = asyncio.create_task(self._receive_loop())

    async def _receive_loop(self) -> None:
        if self._socket is None:
            return
        try:
            async for message in self._socket:
                payload = json.loads(message)
                setup_complete = payload.get("setupComplete")
                if setup_complete is not None:
                    if self._setup_complete is not None:
                        self._setup_complete.set()
                    self._debug_events.put_nowait(
                        SpeechDebugEvent(provider="gemini", status="setup_complete", model=self.model)
                    )
                text = payload.get("serverContent", {}).get("inputTranscription", {}).get("text")
                if not text:
                    continue
                normalized = " ".join(str(text).split())
                if not normalized or normalized == self._last_text:
                    continue
                self._last_text = normalized
                self._transcripts_received += 1
                self._debug_events.put_nowait(
                    SpeechDebugEvent(
                        provider="gemini",
                        status="transcript_received",
                        detail=normalized[:180],
                        chunksSent=self._chunks_sent,
                        bytesSent=self._bytes_sent,
                        transcriptsReceived=self._transcripts_received,
                        rms=self._last_rms,
                        model=self.model,
                    )
                )
                await self._events.put(
                    CaptionEvent(
                        id=str(uuid.uuid4()),
                        text=normalized,
                        startTime=time.time(),
                        duration=self.caption_duration,
                        isFinal=bool(payload.get("serverContent", {}).get("turnComplete", False)),
                    )
                )
        except Exception as exc:
            self._socket = None
            self._setup_complete = None
            self._debug_events.put_nowait(
                SpeechDebugEvent(provider="gemini", status="receive_error", detail=str(exc)[:260], model=self.model)
            )

    def drain_debug_events(self) -> list[SpeechDebugEvent]:
        events: list[SpeechDebugEvent] = []
        while not self._debug_events.empty():
            events.append(self._debug_events.get_nowait())
        return events


def float_samples_to_pcm16(samples: list[float], sample_rate: int, target_rate: int = 16000) -> bytes:
    if sample_rate <= 0 or not samples:
        return b""
    step = sample_rate / target_rate
    output = bytearray()
    index = 0.0
    while int(index) < len(samples):
        sample = max(-1.0, min(1.0, float(samples[int(index)])))
        value = int(sample * 32767) if sample >= 0 else int(sample * 32768)
        output.extend(value.to_bytes(2, byteorder="little", signed=True))
        index += step
    return bytes(output)


def pcm16_to_float_samples(pcm: bytes) -> list[float]:
    samples: list[float] = []
    for index in range(0, len(pcm) - 1, 2):
        value = int.from_bytes(pcm[index:index + 2], byteorder="little", signed=True)
        samples.append(max(-1.0, min(1.0, value / 32768)))
    return samples


def audio_rms(samples: list[float]) -> float:
    if not samples:
        return 0.0
    total = sum(float(sample) * float(sample) for sample in samples)
    return (total / len(samples)) ** 0.5


def create_speech_transcriber() -> SpeechTranscriber:
    provider = os.getenv("OPENSTREAM_STT_PROVIDER", "moonshine").lower()
    if provider == "gemini":
        return GeminiLiveTranscriber()
    if provider == "dev":
        return DevelopmentTranscriber()
    return MoonshineTranscriber()
