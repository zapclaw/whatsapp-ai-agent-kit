"""Verification of the X-ZapClaw-Signature header."""

import hashlib
import hmac
import re
from typing import Optional

_HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$", re.IGNORECASE)


def verify_signature(raw_body: bytes, header: Optional[str], secret: str) -> bool:
    """True when `header` ("sha256=<hex>") is the HMAC-SHA256 of the RAW body under `secret`.

    The comparison is constant time. Anything malformed is a refusal, never an exception.
    """
    if not isinstance(header, str) or not header.startswith("sha256="):
        return False
    given = header[len("sha256="):]
    if not _HEX_SHA256.match(given):
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode("ascii"), given.lower().encode("ascii"))
