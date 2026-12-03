import hashlib
import hmac
import unittest

from app.signature import verify_signature

SECRET = "whsec_test"
BODY = '{"event":"message.received",  "data":{"text":{"body":"caf\u00e9"}}}\n'.encode("utf-8")


def sign(body, secret=SECRET):
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


class SignatureTest(unittest.TestCase):
    def test_accepts_a_valid_signature_over_the_raw_bytes(self):
        self.assertTrue(verify_signature(BODY, sign(BODY), SECRET))

    def test_refuses_a_body_changed_by_one_byte(self):
        self.assertFalse(verify_signature(BODY + b" ", sign(BODY), SECRET))

    def test_refuses_reserialized_json_because_the_signature_covers_the_raw_bytes(self):
        import json

        self.assertFalse(verify_signature(json.dumps(json.loads(BODY)).encode(), sign(BODY), SECRET))

    def test_refuses_a_signature_made_with_another_secret(self):
        self.assertFalse(verify_signature(BODY, sign(BODY, "other"), SECRET))

    def test_refuses_a_missing_empty_malformed_or_short_header_without_raising(self):
        for header in (None, "", "sha256=", "sha256=zz", sign(BODY)[:-2], sign(BODY).replace("sha256=", ""), 42, "sha256=\u00e9" * 3):
            self.assertFalse(verify_signature(BODY, header, SECRET), header)


if __name__ == "__main__":
    unittest.main()
