import pytest

from openstream_api.models import FrameMessage
from openstream_api.speech import DevelopmentTranscriber, audio_rms, float_samples_to_pcm16, pcm16_to_float_samples
from openstream_api.vision import DevelopmentVisionGrounder, parse_grounding_subjects


@pytest.mark.anyio
async def test_development_transcriber_normalizes_text() -> None:
    event = await DevelopmentTranscriber().transcribe_text("  hello   codex  ")

    assert event.text == "hello codex"
    assert event.isFinal is True


@pytest.mark.anyio
async def test_development_vision_grounder_returns_person_box() -> None:
    event = await DevelopmentVisionGrounder().locate_subjects(FrameMessage(type="frame", frameTime=2.5))

    assert event.frameTime == 2.5
    assert event.subjects[0].label == "person"
    assert len(event.subjects[0].bbox) == 4


def test_parse_grounding_subjects_accepts_liquid_array_format() -> None:
    subjects = parse_grounding_subjects('[{"label":"person","bbox":[0.1,0.2,0.8,0.9]}]')

    assert subjects[0].label == "person"
    assert subjects[0].bbox == (0.1, 0.2, 0.8, 0.9)


def test_parse_grounding_subjects_accepts_legacy_subjects_object() -> None:
    subjects = parse_grounding_subjects('{"subjects":[{"label":"person","bbox":[0.2,0.3,0.7,0.95],"confidence":0.82}]}')

    assert subjects[0].confidence == 0.82


def test_float_samples_to_pcm16_resamples_to_16khz() -> None:
    pcm = float_samples_to_pcm16([0.0] * 48000, 48000)

    assert len(pcm) == 32000


def test_audio_rms_reports_signal_level() -> None:
    assert audio_rms([0.0, 1.0, -1.0, 0.0]) == pytest.approx(0.7071, rel=0.001)


def test_pcm16_to_float_samples_round_trips_shape() -> None:
    pcm = float_samples_to_pcm16([0.0, 0.5, -0.5], 16000)

    samples = pcm16_to_float_samples(pcm)

    assert len(samples) == 3
    assert samples[1] == pytest.approx(0.5, rel=0.01)
