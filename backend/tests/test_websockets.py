from fastapi.testclient import TestClient

from openstream_api import main
from openstream_api.main import app
from openstream_api.speech import DevelopmentTranscriber


def test_caption_websocket_accepts_development_transcript() -> None:
    client = TestClient(app)

    with client.websocket_connect("/ws/captions") as websocket:
        websocket.send_json({"type": "transcript", "text": "hello codex"})
        data = websocket.receive_json()

    assert data["text"] == "hello codex"
    assert data["isFinal"] is True


def test_caption_websocket_accepts_audio_chunks(monkeypatch) -> None:
    monkeypatch.setattr(main, "speech_transcriber", DevelopmentTranscriber())
    client = TestClient(app)

    with client.websocket_connect("/ws/captions") as websocket:
        websocket.send_json({"type": "audio", "samples": [0.0, 0.1, -0.1], "sampleRate": 16000})


def test_vision_websocket_returns_subjects() -> None:
    client = TestClient(app)

    with client.websocket_connect("/ws/vision") as websocket:
        websocket.send_json({"type": "frame", "frameTime": 4.0, "width": 1920, "height": 1080})
        data = websocket.receive_json()

    assert data["subjects"][0]["label"] == "person"
