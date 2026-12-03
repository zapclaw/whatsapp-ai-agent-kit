import unittest
from types import SimpleNamespace as NS

from app.model import create_model


class StubClient:
    def __init__(self, response):
        self.requests = []
        self.messages = NS(create=self._create)
        self._response = response

    def _create(self, **request):
        self.requests.append(request)
        return self._response


def response(stop_reason, *blocks):
    return NS(stop_reason=stop_reason, content=list(blocks))


class ModelTest(unittest.TestCase):
    def test_sends_the_instructions_as_the_system_prompt_with_no_temperature_and_no_forced_tool_choice(self):
        client = StubClient(response("end_turn", NS(type="text", text=" We open at 9am. ")))
        decide = create_model("claude-sonnet-5-5", "low", 512, "You are the assistant of Cafe Azul.", client)
        messages = [{"role": "user", "content": "hours?"}]
        self.assertEqual(decide(messages), {"kind": "reply", "text": "We open at 9am."})
        request = client.requests[0]
        self.assertEqual(request["model"], "claude-sonnet-5-5")
        self.assertEqual(request["max_tokens"], 512)
        self.assertEqual(request["output_config"], {"effort": "low"})
        self.assertTrue(request["system"].startswith("You are the assistant of Cafe Azul."))
        self.assertEqual(request["messages"], messages)
        self.assertEqual(request["tools"][0]["name"], "hand_off_to_human")
        for key in ("temperature", "top_p", "top_k", "tool_choice", "thinking"):
            self.assertNotIn(key, request)

    def test_a_hand_off_to_human_call_becomes_a_handoff(self):
        client = StubClient(
            response("tool_use", NS(type="text", text="One moment"), NS(type="tool_use", name="hand_off_to_human", input={"reason": "Wants a refund"}))
        )
        decide = create_model("m", "low", 100, "x", client)
        self.assertEqual(decide([{"role": "user", "content": "refund"}]), {"kind": "handoff", "reason": "Wants a refund"})

    def test_a_refusal_or_an_empty_answer_becomes_a_handoff_never_a_silent_failure(self):
        for resp in (response("refusal"), response("end_turn")):
            decide = create_model("m", "low", 100, "x", StubClient(resp))
            self.assertEqual(decide([{"role": "user", "content": "hi"}])["kind"], "handoff")


if __name__ == "__main__":
    unittest.main()
