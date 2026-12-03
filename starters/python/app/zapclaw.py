"""The one ZapClaw call the starter makes: POST /api/v1/send/text."""

import json
import urllib.error
import urllib.request
from typing import Callable, Dict, Tuple

MAX_TEXT = 4096  # the limit of POST /api/v1/send/text

# (url, headers, body bytes, timeout seconds) -> (status, response text). Replaceable in tests.
Post = Callable[[str, Dict[str, str], bytes, float], Tuple[int, str]]


class SendError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"ZapClaw answered {status}")
        self.status = status
        self.body = body


def http_post(url: str, headers: Dict[str, str], body: bytes, timeout: float) -> Tuple[int, str]:
    """A plain HTTPS POST that returns the status instead of raising on 4xx and 5xx."""
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 (https URLs from config)
            return response.status, response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", "replace")


class ZapClaw:
    def __init__(self, api_url: str, api_key: str, post: Post = http_post):
        self._api_url = api_url
        self._api_key = api_key
        self._post = post

    def send_text(self, *, from_number: str, to: str, text: str, idempotency_key: str) -> int:
        """`from_number` is the connected number (digits), `to` the customer's number or BSUID."""
        body = json.dumps({"from": from_number, "to": to, "text": text[:MAX_TEXT]}).encode("utf-8")
        headers = {"Content-Type": "application/json", "X-API-Key": self._api_key, "Idempotency-Key": idempotency_key}
        status, response = self._post(f"{self._api_url}/api/v1/send/text", headers, body, 15.0)
        # 201 sent; 202 accepted without confirmation (Meta neither accepted nor refused, or held for approval).
        if status not in (201, 202):
            raise SendError(status, response[:500])
        return status


def make_notifier(url: str, post: Post = http_post):
    """The optional notification: a JSON POST to HANDOFF_NOTIFY_URL. Returns None when unset."""
    if not url:
        return None

    def notify(payload: dict) -> None:
        body = json.dumps({"event": "handoff", **payload}).encode("utf-8")
        status, _ = post(url, {"Content-Type": "application/json"}, body, 10.0)
        if not 200 <= status < 300:
            raise RuntimeError(f"notify URL answered {status}")

    return notify
