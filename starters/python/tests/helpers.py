import copy
import json

from app.config import load_config

NOW = 1_796_310_000.0  # 2026-12-03 15:00:00 UTC
PHONE_NUMBER_ID = "964283400112599"


def test_config(**extra):
    env = {"ZAPCLAW_API_KEY": "zc_live_test", "ZAPCLAW_WEBHOOK_SECRET": "whsec_test", **extra}
    return load_config(env)


def received(**data_overrides):
    """A message.received event as documented at https://zapclaw.app/docs.html#webhook-events"""
    event = {
        "event": "message.received",
        "sequence": 1,
        "timestamp": "2026-12-03T15:00:00.000Z",
        "data": {
            "from": "5511888888888",
            "user_id": "BR.1A2B3C4D5E6F7G8H9I0J",
            "contact_name": "Maria Silva",
            "message_id": "wamid.A",
            "type": "text",
            "timestamp": str(int(NOW) - 5),
            "text": {"body": "What are your opening hours?"},
        },
        "account": {"phone_number_id": PHONE_NUMBER_ID, "display_name": "My Business", "display_phone_number": "+1 555 161-7409"},
    }
    event["data"].update(copy.deepcopy(data_overrides))
    return event


class FakePost:
    """Records requests and answers with the given statuses in order (default 201)."""

    def __init__(self, statuses=()):
        self.statuses = list(statuses)
        self.calls = []

    def __call__(self, url, headers, body, timeout):
        self.calls.append({"url": url, "headers": headers, "body": json.loads(body)})
        return (self.statuses.pop(0) if self.statuses else 201), "{}"
