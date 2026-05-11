from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


BBox = tuple[float, float, float, float]


class CaptionWord(BaseModel):
    text: str
    startTime: float
    endTime: float


class CaptionEvent(BaseModel):
    type: Literal["caption"] = "caption"
    id: str
    text: str
    startTime: float
    duration: float
    isFinal: bool
    words: list[CaptionWord] | None = None


class SpeechDebugEvent(BaseModel):
    type: Literal["speech_debug"] = "speech_debug"
    provider: str
    status: str
    detail: str | None = None
    chunksSent: int | None = None
    bytesSent: int | None = None
    transcriptsReceived: int | None = None
    latencyMs: int | None = None
    rms: float | None = None
    model: str | None = None


class VisionSubject(BaseModel):
    label: str
    bbox: BBox = Field(description="Normalized [x1, y1, x2, y2] coordinates.")
    confidence: float | None = None


class VisionDebug(BaseModel):
    provider: str
    latencyMs: int
    fallback: bool
    model: str | None = None
    requestId: str | None = None
    promptHash: str | None = None
    promptPreview: str | None = None
    error: str | None = None
    rawPreview: str | None = None


class VisionGroundingEvent(BaseModel):
    frameTime: float
    subjects: list[VisionSubject]
    debug: VisionDebug | None = None


class TranscriptMessage(BaseModel):
    type: Literal["transcript"]
    text: str


class AudioMessage(BaseModel):
    type: Literal["audio"]
    samples: list[float]
    sampleRate: int
    rms: float | None = None


class AudioPcm16Message(BaseModel):
    type: Literal["audio_pcm16"]
    data: str
    sampleRate: int
    rms: float | None = None


class AudioEndMessage(BaseModel):
    type: Literal["audio_end"]


class FrameMessage(BaseModel):
    type: Literal["frame"]
    requestId: str | None = None
    frameTime: float = 0
    width: int | None = None
    height: int | None = None
    image: str | None = None
    prompt: str | None = None
