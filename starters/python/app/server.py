"""The HTTP server: POST /webhook, GET /health and the optional admin routes."""

import hashlib
import hmac
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from .config import Config, load_config, load_dotenv, read_instructions
from .handler import Handler
from .model import create_model
from .signature import verify_signature
from .store import Store
from .zapclaw import ZapClaw, make_notifier

MAX_BODY_BYTES = 1024 * 1024


def log(message: str, **fields: Any) -> None:
    print(json.dumps({"time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "message": message, **fields}), flush=True)


def build_server(cfg: Config, handler: Handler, store: Store, run: Callable[[Callable[[], Any]], Any] = None) -> ThreadingHTTPServer:
    """`run` starts the work after the 200 is sent; by default a daemon thread. Tests pass their own."""

    def start_background(job: Callable[[], Any]) -> None:
        threading.Thread(target=job, daemon=True).start()

    spawn = run or start_background

    class Routes(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # silence the default access log
            return

        def _send(self, status: int, body: dict) -> None:
            payload = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def _read_body(self) -> bytes:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY_BYTES:
                raise OverflowError
            return self.rfile.read(length)

        def _is_admin(self) -> bool:
            expected = hashlib.sha256(f"Bearer {cfg.admin_token}".encode()).digest()
            given = hashlib.sha256((self.headers.get("Authorization") or "").encode()).digest()
            return cfg.admin_token != "" and hmac.compare_digest(expected, given)

        def do_GET(self) -> None:
            path = self.path.split("?", 1)[0]
            if path == "/health":
                return self._send(200, {"ok": True})
            if path == "/admin/handoffs":
                if not cfg.admin_token:
                    return self._send(404, {"error": "not found"})
                if not self._is_admin():
                    return self._send(401, {"error": "unauthorized"})
                return self._send(200, {"handoffs": store.handoffs()})
            return self._send(404, {"error": "not found"})

        def do_POST(self) -> None:
            path = self.path.split("?", 1)[0]
            try:
                raw = self._read_body()  # the RAW bytes: the signature covers exactly these
            except (OverflowError, ValueError):
                return self._send(413, {"error": "body too large"})
            if path == "/webhook":
                if not verify_signature(raw, self.headers.get("X-ZapClaw-Signature"), cfg.webhook_secret):
                    return self._send(401, {"error": "invalid signature"})
                try:
                    event = json.loads(raw.decode("utf-8"))
                except ValueError:
                    return self._send(400, {"error": "invalid JSON"})
                self._send(200, {"ok": True})  # acknowledge inside ZapClaw's 10 second limit, answer afterwards
                spawn(lambda: handler.handle_event(event))
                return None
            if path in ("/admin/resume", "/admin/pause"):
                if not cfg.admin_token:
                    return self._send(404, {"error": "not found"})
                if not self._is_admin():
                    return self._send(401, {"error": "unauthorized"})
                try:
                    contact = json.loads(raw.decode("utf-8") or "{}").get("contact")
                except (ValueError, AttributeError):
                    contact = None
                if not isinstance(contact, str) or not contact.strip():
                    return self._send(400, {"error": "contact is required"})
                contact_id = store.resolve(contact)  # the contact id from the alert, or a phone number the bot has seen
                if path == "/admin/pause":
                    store.hand_off(contact_id, "paused by the business")
                    return self._send(200, {"paused": True, "contact": contact_id})
                return self._send(200, {"resumed": store.resume(contact_id), "contact": contact_id})
            return self._send(404, {"error": "not found"})

    return ThreadingHTTPServer((cfg.host, cfg.port), Routes)


def main() -> None:
    load_dotenv()
    try:
        cfg = load_config()
        instructions = read_instructions(cfg.instructions_file)
    except (ValueError, OSError) as error:
        log("startup failed", error=str(error))
        sys.exit(1)
    store = Store(cfg.db_path, cfg.history_turns)
    model = create_model(cfg.model, cfg.effort, cfg.max_tokens, instructions)
    handler = Handler(cfg, store, model, ZapClaw(cfg.api_url, cfg.api_key), make_notifier(cfg.handoff_notify_url), log)
    server = build_server(cfg, handler, store)
    log("listening", host=cfg.host, port=cfg.port, model=cfg.model)
    server.serve_forever()


if __name__ == "__main__":
    main()
