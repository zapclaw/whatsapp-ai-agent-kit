"""What the starter does with one webhook event.

Everything it needs is passed in, so tests replace the model, the ZapClaw client, the store and the clock.
"""

import re
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

from .config import Config


def _mask(contact: str) -> str:
    return "***" + contact[-4:] if len(contact) > 4 else "***"


class Handler:
    def __init__(
        self,
        cfg: Config,
        store: Any,
        model: Callable[[list], Dict[str, str]],
        zapclaw: Any,
        notify: Optional[Callable[[dict], None]] = None,
        log: Callable[..., None] = lambda message, **fields: None,
        now: Callable[[], float] = time.time,
    ):
        self._cfg = cfg
        self._store = store
        self._model = model
        self._zapclaw = zapclaw
        self._notify = notify
        self._log = log
        self._now = now
        self._locks: Dict[str, threading.Lock] = {}
        self._locks_guard = threading.Lock()
        # Each keyword matches at the start of a word, so "human" also catches "humano".
        self._patterns = [re.compile(r"\b" + re.escape(k)) for k in cfg.handoff_keywords]

    def _wants_person(self, text: str) -> bool:
        lower = text.lower()
        return any(p.search(lower) for p in self._patterns)

    def _skip_reason(self, event: Any) -> Optional[str]:
        """Why the event is not answered, or None when it is a received text message to answer."""
        if not isinstance(event, dict) or event.get("event") != "message.received":
            return "not a received message"
        data = event.get("data") or {}
        text = (data.get("text") or {}).get("body")
        if data.get("type") != "text" or not isinstance(text, str) or not text.strip():
            return "not text"
        if not isinstance(data.get("message_id"), str) or not data["message_id"]:
            return "no message id"
        if not (data.get("user_id") or data.get("from")):
            return "no contact"
        if self._cfg.phone_number_id and (event.get("account") or {}).get("phone_number_id") != self._cfg.phone_number_id:
            return "other number"
        try:
            sent_at = float(data.get("timestamp"))
        except (TypeError, ValueError):
            sent_at = None
        if sent_at is not None and self._now() - sent_at > self._cfg.max_age_seconds:
            return "too old to answer"
        return None

    def _hand_off(self, contact: str, to: str, from_number: str, reason: str, data: dict) -> None:
        self._store.hand_off(contact, reason)
        self._log("handoff", contact=_mask(contact), reason=reason)
        if self._notify:
            try:
                self._notify(
                    {
                        "contact": contact,
                        "phone": data.get("from"),
                        "name": data.get("contact_name"),
                        "reason": reason,
                        "lastMessage": data["text"]["body"].strip(),
                        "at": datetime.fromtimestamp(self._now(), timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                    }
                )
            except Exception as error:  # the notification is best effort
                self._log("notify failed", error=str(error))
        try:
            self._zapclaw.send_text(
                from_number=from_number, to=to, text=self._cfg.handoff_message, idempotency_key=f"handoff-{data['message_id']}"
            )
        except Exception as error:
            self._log("handoff message failed", status=getattr(error, "status", None), error=str(error))

    def _process(self, event: dict) -> str:
        data = event["data"]
        contact = str(data.get("user_id") or data.get("from"))
        to = str(data.get("from") or data.get("user_id"))
        from_number = self._cfg.from_number or "".join(
            ch for ch in str((event.get("account") or {}).get("display_phone_number") or "") if ch.isdigit()
        )
        text = data["text"]["body"].strip()
        if not from_number:
            raise ValueError("No sender number: set ZAPCLAW_FROM")
        self._store.remember(contact, str(data["from"]) if data.get("from") else "")

        if self._store.is_handed_off(contact):
            return "handed off: a person has this conversation"
        if self._wants_person(text):
            self._hand_off(contact, to, from_number, "The customer asked for a person.", data)
            return "handed off: customer asked"
        decision = self._model(self._store.history(contact) + [{"role": "user", "content": text}])
        if decision["kind"] == "handoff":
            self._hand_off(contact, to, from_number, decision["reason"], data)
            return "handed off: model decided"
        self._zapclaw.send_text(
            from_number=from_number, to=to, text=decision["text"], idempotency_key=f"reply-{data['message_id']}"
        )
        self._store.add_turn(contact, text, decision["text"])
        return "answered"

    def handle_event(self, event: Any) -> str:
        """Handles one verified event. Never raises: the outcome is returned and logged."""
        skip = self._skip_reason(event)
        if skip:
            return f"ignored: {skip}"
        message_id = event["data"]["message_id"]
        if not self._store.claim(message_id):
            return "ignored: message already handled"
        contact = str(event["data"].get("user_id") or event["data"].get("from"))
        with self._locks_guard:
            lock = self._locks.setdefault(contact, threading.Lock())
        with lock:  # one contact is handled in order
            try:
                outcome = self._process(event)
                self._store.finish(message_id)
            except Exception as error:
                self._store.release(message_id)  # a resend of this message is handled again
                self._log("failed", contact=_mask(contact), status=getattr(error, "status", None), error=str(error))
                outcome = f"failed: {error}"
        self._log("event", contact=_mask(contact), outcome=outcome)
        return outcome
