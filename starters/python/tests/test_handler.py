import threading
import unittest

from app.handler import Handler
from app.store import Store
from app.zapclaw import ZapClaw, make_notifier
from tests.helpers import NOW, FakePost, received, test_config

HANDOFF_TEXT = "I am passing you to a member of our team, who will reply here as soon as possible."


def setup(answers=(), statuses=(), **env):
    cfg = test_config(**env)
    store = Store(":memory:", cfg.history_turns)
    queue = list(answers)
    model_calls = []

    def model(messages):
        model_calls.append(messages)
        nxt = queue.pop(0) if queue else {"kind": "reply", "text": "We open at 9am."}
        if isinstance(nxt, Exception):
            raise nxt
        return nxt

    zc_post, notify_post = FakePost(statuses), FakePost()
    handler = Handler(
        cfg, store, model, ZapClaw(cfg.api_url, cfg.api_key, zc_post), make_notifier(cfg.handoff_notify_url, notify_post), now=lambda: NOW
    )
    return handler, store, model_calls, zc_post, notify_post


class HandlerTest(unittest.TestCase):
    def test_answers_a_text_message_with_the_documented_send_request(self):
        handler, _, model_calls, zc, _ = setup()
        self.assertEqual(handler.handle_event(received()), "answered")
        self.assertEqual(model_calls, [[{"role": "user", "content": "What are your opening hours?"}]])
        self.assertEqual(len(zc.calls), 1)
        call = zc.calls[0]
        self.assertEqual(call["url"], "https://api.zapclaw.app/api/v1/send/text")
        self.assertEqual(call["headers"]["X-API-Key"], "zc_live_test")
        self.assertEqual(call["headers"]["Idempotency-Key"], "reply-wamid.A")
        self.assertEqual(call["body"], {"from": "15551617409", "to": "5511888888888", "text": "We open at 9am."})

    def test_sends_from_zapclaw_from_when_set_and_to_the_bsuid_when_the_phone_is_hidden(self):
        handler, _, _, zc, _ = setup(ZAPCLAW_FROM="+1 555 000 1111")
        handler.handle_event(received(**{"from": None}))
        self.assertEqual(zc.calls[0]["body"], {"from": "15550001111", "to": "BR.1A2B3C4D5E6F7G8H9I0J", "text": "We open at 9am."})

    def test_the_same_message_id_twice_answers_once(self):
        handler, _, model_calls, zc, _ = setup()
        self.assertEqual(handler.handle_event(received()), "answered")
        self.assertEqual(handler.handle_event(received()), "ignored: message already handled")
        self.assertEqual(len(model_calls), 1)
        self.assertEqual(len(zc.calls), 1)

    def test_two_copies_arriving_at_the_same_time_answer_once(self):
        handler, _, _, zc, _ = setup()
        results = []
        threads = [threading.Thread(target=lambda: results.append(handler.handle_event(received()))) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(sorted(results), ["answered", "ignored: message already handled"])
        self.assertEqual(len(zc.calls), 1)

    def test_a_failed_attempt_is_handled_again_when_the_message_is_resent(self):
        handler, _, _, zc, _ = setup(answers=[RuntimeError("model down")])
        self.assertTrue(handler.handle_event(received()).startswith("failed"))
        self.assertEqual(len(zc.calls), 0)
        self.assertEqual(handler.handle_event(received()), "answered")
        self.assertEqual(len(zc.calls), 1)

    def test_a_closed_window_422_is_a_failure_and_nothing_is_stored(self):
        handler, store, _, _, _ = setup(statuses=[422])
        self.assertTrue(handler.handle_event(received()).startswith("failed: ZapClaw answered 422"))
        self.assertEqual(store.history("BR.1A2B3C4D5E6F7G8H9I0J"), [])

    def test_sends_the_earlier_turns_to_the_model_and_trims_history_to_n_turns(self):
        handler, _, model_calls, _, _ = setup(HISTORY_TURNS="2")
        for i in range(1, 5):
            handler.handle_event(received(message_id=f"wamid.{i}", text={"body": f"q{i}"}))
        self.assertEqual(len(model_calls[0]), 1)
        self.assertEqual(len(model_calls[2]), 5)  # 2 turns kept (4 messages) + the new customer message
        self.assertEqual(len(model_calls[3]), 5)
        self.assertEqual(model_calls[3][0]["content"], "q2")

    def test_ignores_statuses_echoes_media_other_numbers_empty_text_and_old_messages(self):
        handler, _, model_calls, zc, _ = setup(ZAPCLAW_PHONE_NUMBER_ID="964283400112599")
        other_number = received()
        other_number["account"] = {"phone_number_id": "111"}
        cases = [
            {"event": "message.status", "data": {"message_id": "wamid.S", "status": "delivered"}},
            {"event": "message.echo", "data": {"to": "5511888888888", "message_id": "wamid.E", "type": "text", "text": {"body": "hi"}}},
            {"event": "account.account_update", "data": {"event": "ACCOUNT_RESTRICTION"}},
            received(type="image", text=None),
            received(text={"body": "   "}),
            other_number,
            received(timestamp=str(int(NOW) - 7200)),
            None,
            "not an object",
        ]
        for event in cases:
            self.assertTrue(handler.handle_event(event).startswith("ignored"), event)
        self.assertEqual(model_calls, [])
        self.assertEqual(zc.calls, [])

    def test_hands_off_when_the_customer_asks_for_a_person_in_three_languages(self):
        for body in ("I want to talk to a human", "quero falar com um atendente", "necesito un asesor, por favor"):
            handler, store, model_calls, zc, _ = setup()
            self.assertEqual(handler.handle_event(received(text={"body": body})), "handed off: customer asked")
            self.assertEqual(model_calls, [])
            self.assertTrue(store.is_handed_off("BR.1A2B3C4D5E6F7G8H9I0J"))
            self.assertEqual(len(zc.calls), 1)
            self.assertEqual(zc.calls[0]["body"]["text"], HANDOFF_TEXT)

    def test_hands_off_when_the_model_decides_notifies_the_business_and_then_stays_silent(self):
        handler, store, model_calls, zc, notify = setup(
            answers=[{"kind": "handoff", "reason": "Refund request"}],
            HANDOFF_NOTIFY_URL="https://hooks.example.com/zc",
            HANDOFF_MESSAGE="Um atendente vai responder em breve.",
        )
        self.assertEqual(handler.handle_event(received()), "handed off: model decided")
        self.assertTrue(store.is_handed_off("BR.1A2B3C4D5E6F7G8H9I0J"))
        self.assertEqual(zc.calls[0]["body"]["text"], "Um atendente vai responder em breve.")
        self.assertEqual(len(notify.calls), 1)
        self.assertEqual(notify.calls[0]["url"], "https://hooks.example.com/zc")
        self.assertEqual(
            notify.calls[0]["body"],
            {
                "event": "handoff",
                "contact": "BR.1A2B3C4D5E6F7G8H9I0J",
                "phone": "5511888888888",
                "name": "Maria Silva",
                "reason": "Refund request",
                "lastMessage": "What are your opening hours?",
                "at": "2026-12-03T15:00:00.000Z",
            },
        )
        # Later messages from this contact get no answer and no model call.
        self.assertEqual(handler.handle_event(received(message_id="wamid.B")), "handed off: a person has this conversation")
        self.assertEqual(len(model_calls), 1)
        self.assertEqual(len(zc.calls), 1)
        # Another contact is not affected.
        self.assertEqual(handler.handle_event(received(message_id="wamid.C", user_id="BR.OTHER", **{"from": "5511777777777"})), "answered")

    def test_remembers_the_phone_of_a_contact_so_the_owner_can_name_it(self):
        handler, store, _, _, _ = setup()
        handler.handle_event(received())
        self.assertEqual(store.resolve("+55 (11) 88888-8888"), "BR.1A2B3C4D5E6F7G8H9I0J")
        self.assertEqual(store.resolve("BR.SOMEONE"), "BR.SOMEONE")

    def test_answers_again_once_the_business_turns_the_bot_back_on(self):
        handler, store, _, _, _ = setup(answers=[{"kind": "handoff", "reason": "x"}])
        handler.handle_event(received())
        self.assertEqual(handler.handle_event(received(message_id="wamid.B")), "handed off: a person has this conversation")
        store.resume("BR.1A2B3C4D5E6F7G8H9I0J")
        self.assertEqual(handler.handle_event(received(message_id="wamid.C")), "answered")

    def test_a_broken_notify_url_does_not_stop_the_handoff_message(self):
        cfg = test_config(HANDOFF_NOTIFY_URL="https://hooks.example.com/zc")
        zc = FakePost()
        handler = Handler(
            cfg, Store(), lambda m: {"kind": "handoff", "reason": "x"}, ZapClaw(cfg.api_url, cfg.api_key, zc),
            make_notifier(cfg.handoff_notify_url, FakePost([500])), now=lambda: NOW,
        )
        self.assertEqual(handler.handle_event(received()), "handed off: model decided")
        self.assertEqual(len(zc.calls), 1)


if __name__ == "__main__":
    unittest.main()
