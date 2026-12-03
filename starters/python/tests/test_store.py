import os
import tempfile
import unittest

from app.store import Store


class StoreTest(unittest.TestCase):
    def test_keeps_only_the_last_n_turns_and_starts_with_a_customer_message(self):
        store = Store(":memory:", 3)
        for i in range(1, 6):
            store.add_turn("c1", f"question {i}", f"answer {i}")
        history = store.history("c1")
        self.assertEqual(len(history), 6)
        self.assertEqual(history[0], {"role": "user", "content": "question 3"})
        self.assertEqual(history[-1], {"role": "assistant", "content": "answer 5"})
        self.assertEqual(store.history("someone else"), [])

    def test_a_message_id_is_claimed_once_until_it_is_released(self):
        store = Store()
        self.assertTrue(store.claim("wamid.A"))
        self.assertFalse(store.claim("wamid.A"))
        store.release("wamid.A")
        self.assertTrue(store.claim("wamid.A"))
        store.finish("wamid.A")
        self.assertFalse(store.claim("wamid.A"))

    def test_a_claim_that_never_finished_can_be_taken_again_after_ten_minutes(self):
        clock = [1_000_000.0]
        store = Store(":memory:", 3, lambda: clock[0])
        self.assertTrue(store.claim("wamid.B"))
        clock[0] += 11 * 60
        self.assertTrue(store.claim("wamid.B"))

    def test_handoff_state_is_per_contact_and_can_be_resumed(self):
        store = Store()
        store.hand_off("c1", "asked for a person")
        self.assertTrue(store.is_handed_off("c1"))
        self.assertFalse(store.is_handed_off("c2"))
        self.assertEqual(store.handoffs()[0]["contact"], "c1")
        self.assertTrue(store.resume("c1"))
        self.assertFalse(store.resume("c1"))
        self.assertFalse(store.is_handed_off("c1"))

    def test_a_sqlite_file_keeps_history_and_handoffs_across_a_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "agent.db")
            first = Store(path, 3)
            first.add_turn("c1", "hello", "hi")
            first.hand_off("c1", "test")
            first.close()
            second = Store(path, 3)
            self.assertEqual(len(second.history("c1")), 2)
            self.assertTrue(second.is_handed_off("c1"))
            second.close()


if __name__ == "__main__":
    unittest.main()
