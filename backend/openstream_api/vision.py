from __future__ import annotations

import json
import os
import hashlib
import time
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from .models import FrameMessage, VisionDebug, VisionGroundingEvent, VisionSubject

DEFAULT_GROUNDING_PROMPT = (
    "Inspect the image and detect only the livestream creator's visible face. "
    "Provide result as valid JSON and no markdown: "
    "[{\"label\": \"face\", \"bbox\": [x1,y1,x2,y2]}]. "
    "The bbox must tightly surround the face, not the full body. "
    "Coordinates must be normalized to 0-1. If no face is visible, return []."
)


class VisionGrounder(Protocol):
    async def locate_subjects(self, frame: FrameMessage) -> VisionGroundingEvent:
        """Return normalized subject boxes for the sampled frame."""


@dataclass
class DevelopmentVisionGrounder:
    """Stable subject box for UI development before LFM weights are configured."""

    async def locate_subjects(self, frame: FrameMessage) -> VisionGroundingEvent:
        return VisionGroundingEvent(
            frameTime=frame.frameTime,
            subjects=[
                VisionSubject(
                    label="person",
                    bbox=(0.32, 0.12, 0.68, 0.88),
                    confidence=0.72,
                )
            ],
            debug=VisionDebug(provider="development", latencyMs=0, fallback=True, model=None),
        )


class LFMVisionGrounder(DevelopmentVisionGrounder):
    """LFM2.5-VL adapter for a llama.cpp OpenAI-compatible vision server."""

    def __init__(self) -> None:
        self.base_url = os.getenv("OPENSTREAM_LFM_BASE_URL", "http://localhost:8000/v1").rstrip("/")
        self.model_id = os.getenv("OPENSTREAM_LFM_MODEL", "gpt-4-vision-preview")
        self.enabled = os.getenv("OPENSTREAM_LFM_ENABLED", "1") != "0"

    async def locate_subjects(self, frame: FrameMessage) -> VisionGroundingEvent:
        started = time.perf_counter()
        if not self.enabled or not frame.image:
            prompt = frame.prompt.strip() if frame.prompt and frame.prompt.strip() else DEFAULT_GROUNDING_PROMPT
            event = await super().locate_subjects(frame)
            event.debug = VisionDebug(
                provider="llama.cpp",
                latencyMs=int((time.perf_counter() - started) * 1000),
                fallback=True,
                model=self.model_id,
                requestId=frame.requestId,
                promptHash=prompt_hash(prompt),
                promptPreview=prompt[:180],
                error="missing frame image or LFM disabled",
            )
            return event

        prompt = frame.prompt.strip() if frame.prompt and frame.prompt.strip() else DEFAULT_GROUNDING_PROMPT
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.post(
                    f"{self.base_url}/chat/completions",
                    json={
                        "model": self.model_id,
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {"type": "image_url", "image_url": {"url": frame.image}},
                                    {"type": "text", "text": prompt},
                                ],
                            }
                        ],
                        "response_format": {"type": "json_object"},
                        "temperature": 0,
                    },
                )
                response.raise_for_status()
            raw_content = response.json()["choices"][0]["message"]["content"]
            subjects = parse_grounding_subjects(raw_content)
            return VisionGroundingEvent(
                frameTime=frame.frameTime,
                subjects=subjects,
                debug=VisionDebug(
                    provider="llama.cpp",
                    latencyMs=int((time.perf_counter() - started) * 1000),
                    fallback=False,
                    model=self.model_id,
                    requestId=frame.requestId,
                    promptHash=prompt_hash(prompt),
                    promptPreview=prompt[:180],
                    rawPreview=raw_content[:260],
                ),
            )
        except Exception as exc:
            event = await super().locate_subjects(frame)
            event.debug = VisionDebug(
                provider="llama.cpp",
                latencyMs=int((time.perf_counter() - started) * 1000),
                fallback=True,
                model=self.model_id,
                requestId=frame.requestId,
                promptHash=prompt_hash(prompt),
                promptPreview=prompt[:180],
                error=str(exc)[:260],
            )
            return event


def parse_grounding_subjects(raw_content: str) -> list[VisionSubject]:
    parsed = json.loads(raw_content)
    items: Any
    if isinstance(parsed, list):
        items = parsed
    elif isinstance(parsed, dict):
        items = parsed.get("subjects", [])
    else:
        items = []

    subjects: list[VisionSubject] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        bbox = item.get("bbox")
        if not isinstance(bbox, list) or len(bbox) != 4:
            continue
        subjects.append(
            VisionSubject(
                label=str(item.get("label", "person")),
                bbox=tuple(float(value) for value in bbox),
                confidence=item.get("confidence"),
            )
        )
    return subjects


def prompt_hash(prompt: str) -> str:
    return hashlib.sha1(prompt.encode("utf-8")).hexdigest()[:10]
