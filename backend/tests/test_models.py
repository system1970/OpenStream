from openstream_api.models import VisionGroundingEvent


def test_vision_grounding_event_accepts_normalized_bbox() -> None:
    event = VisionGroundingEvent.model_validate(
        {"frameTime": 1.2, "subjects": [{"label": "person", "bbox": [0.1, 0.2, 0.8, 0.9]}]}
    )

    assert event.subjects[0].bbox == (0.1, 0.2, 0.8, 0.9)
