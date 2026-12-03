import hashlib
import hmac
import json
import threading
import unittest
import urllib.error
import urllib.request
from dataclasses import replace

from app.server import build_server
from app.store import Store
from tests.helpers import received, test_config


def sign(raw, secret="whsec_test"):
    return "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()


class FakeHandler:
    def __init__(self):
        self.events = []

    def handle_event(self, event):
        self.events.append(event)


class Running:
    def __init__(self, **env):
        self.cfg = replace(test_config(**env), port=0)  # an ephemeral port
        self.store = Store()
        self.handler = FakeHandler()
        self.server = build_server(self.cfg, self.handler, self.store, run=lambda job: job())  # inline work
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def request(self, method, path, body=None, headers=None):
        request = urllib.request.Request(self.base + path, data=body, headers=headers or {}, method=method)
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class ServerTest(unittest.TestCase):
    def test_a_valid_signature_is_acknowledged_with_200_and_the_event_reaches_the_handler(self):
        s = Running()
        try:
            raw = json.dumps(received(), indent=2).encode()  # whitespace the signature covers
            status, _ = s.request("POST", "/webhook", raw, {"X-ZapClaw-Signature": sign(raw)})
            self.assertEqual(status, 200)
            self.assertEqual(s.handler.events[0]["data"]["message_id"], "wamid.A")
        finally:
            s.close()

    def test_an_invalid_or_missing_signature_is_refused_with_401_and_nothing_is_processed(self):
        s = Running()
        try:
            raw = json.dumps(received()).encode()
            for headers in ({}, {"X-ZapClaw-Signature": sign(raw, "wrong")}, {"X-ZapClaw-Signature": "sha256=abc"}):
                self.assertEqual(s.request("POST", "/webhook", raw, headers)[0], 401)
            self.assertEqual(s.handler.events, [])
        finally:
            s.close()

    def test_a_signed_body_that_is_not_json_is_a_400(self):
        s = Running()
        try:
            self.assertEqual(s.request("POST", "/webhook", b"nope", {"X-ZapClaw-Signature": sign(b"nope")})[0], 400)
        finally:
            s.close()

    def test_admin_routes_are_off_without_admin_token_and_need_it_with_one(self):
        off = Running()
        try:
            self.assertEqual(off.request("GET", "/admin/handoffs")[0], 404)
        finally:
            off.close()
        on = Running(ADMIN_TOKEN="secret-token")
        try:
            on.store.hand_off("c1", "test")
            self.assertEqual(on.request("GET", "/admin/handoffs")[0], 401)
            auth = {"Authorization": "Bearer secret-token"}
            status, body = on.request("GET", "/admin/handoffs", headers=auth)
            self.assertEqual(body["handoffs"][0]["contact"], "c1")
            status, body = on.request("POST", "/admin/resume", json.dumps({"contact": "c1"}).encode(), auth)
            self.assertEqual(body, {"resumed": True, "contact": "c1"})
            self.assertFalse(on.store.is_handed_off("c1"))
            # The owner can name a contact by phone number once the bot has seen it.
            on.store.remember("BR.ABC", "5511888888888")
            status, body = on.request("POST", "/admin/pause", json.dumps({"contact": "+55 11 88888-8888"}).encode(), auth)
            self.assertEqual(body, {"paused": True, "contact": "BR.ABC"})
            self.assertTrue(on.store.is_handed_off("BR.ABC"))
            status, body = on.request("POST", "/admin/resume", json.dumps({"contact": "5511888888888"}).encode(), auth)
            self.assertEqual(body, {"resumed": True, "contact": "BR.ABC"})
        finally:
            on.close()


if __name__ == "__main__":
    unittest.main()
