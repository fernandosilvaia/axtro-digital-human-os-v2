import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator


class MaryEvents(unittest.TestCase):
    def test_closed_events_and_minimal_payload(self):
        folder = Path(__file__).resolve().parents[2] / "experiments/office_voice"
        schema = json.loads((folder / "consultation.json").read_text())
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)
        event = schema["examples"][0]
        validator.validate(event)
        validator.validate(dict(event, stage="closed", outcome="review"))
        for invalid in (
            json.loads((folder / "consultation-invalid.json").read_text()),
            dict(event, stage="closed"),
            dict(event, outcome="review"),
            dict(event, stage="closed", outcome="sold"),
            dict(event, transcript="fixture"),
            dict(event, slide=10),
        ):
            self.assertFalse(validator.is_valid(invalid))

    def test_private_topic_contract_is_not_an_action(self):
        folder = Path(__file__).resolve().parents[2] / "experiments/office_voice"
        schema = json.loads((folder / "topic.json").read_text())
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)
        for label in schema["examples"]:
            validator.validate(label)
        for invalid in (json.loads((folder / "topic-invalid.json").read_text()),
                        "stop", "review", "consent", {"tool": "save"}):
            self.assertFalse(validator.is_valid(invalid))
