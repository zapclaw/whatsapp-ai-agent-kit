"""Short history per contact, processed message ids and handoff state, in SQLite.

":memory:" (the default) keeps everything in memory; a file path keeps it across restarts.
"""

import re
import sqlite3
import threading
import time
from typing import Callable, Dict, List

CLAIM_TTL_SECONDS = 10 * 60  # a claim that never finished (crash) can be taken again
PROCESSED_TTL_SECONDS = 7 * 24 * 3600


class Store:
    def __init__(self, path: str = ":memory:", history_turns: int = 10, now: Callable[[], float] = time.time):
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._lock = threading.Lock()
        self._keep = history_turns * 2
        self._now = now
        with self._lock, self._db:
            self._db.executescript(
                """
                CREATE TABLE IF NOT EXISTS history (
                  id INTEGER PRIMARY KEY AUTOINCREMENT, contact TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS history_contact ON history (contact, id);
                CREATE TABLE IF NOT EXISTS processed (message_id TEXT PRIMARY KEY, state TEXT NOT NULL, at REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS handoff (contact TEXT PRIMARY KEY, reason TEXT NOT NULL, at REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS alias (alias TEXT PRIMARY KEY, contact TEXT NOT NULL);
                """
            )

    def _run(self, sql: str, params: tuple = ()) -> sqlite3.Cursor:
        with self._lock, self._db:
            return self._db.execute(sql, params)

    def history(self, contact: str) -> List[Dict[str, str]]:
        """The last turns of a contact, oldest first, always starting with a customer message."""
        with self._lock:
            rows = self._db.execute(
                "SELECT role, content FROM history WHERE contact = ? ORDER BY id DESC LIMIT ?", (contact, self._keep)
            ).fetchall()
        messages = [{"role": role, "content": content} for role, content in reversed(rows)]
        while messages and messages[0]["role"] != "user":
            messages.pop(0)
        return messages

    def add_turn(self, contact: str, user_text: str, assistant_text: str) -> None:
        """Saves one finished turn and trims the contact to the last `history_turns` turns."""
        with self._lock, self._db:
            self._db.execute("INSERT INTO history (contact, role, content) VALUES (?, 'user', ?)", (contact, user_text))
            self._db.execute(
                "INSERT INTO history (contact, role, content) VALUES (?, 'assistant', ?)", (contact, assistant_text)
            )
            self._db.execute(
                "DELETE FROM history WHERE contact = ? AND id NOT IN "
                "(SELECT id FROM history WHERE contact = ? ORDER BY id DESC LIMIT ?)",
                (contact, contact, self._keep),
            )

    def claim(self, message_id: str) -> bool:
        """True when this call took the message id; False when it is being or was already handled."""
        now = self._now()
        with self._lock, self._db:
            self._db.execute(
                "DELETE FROM processed WHERE (state = 'done' AND at < ?) OR (state = 'processing' AND at < ?)",
                (now - PROCESSED_TTL_SECONDS, now - CLAIM_TTL_SECONDS),
            )
            cursor = self._db.execute(
                "INSERT OR IGNORE INTO processed (message_id, state, at) VALUES (?, 'processing', ?)", (message_id, now)
            )
            return cursor.rowcount == 1

    def finish(self, message_id: str) -> None:
        self._run("UPDATE processed SET state = 'done', at = ? WHERE message_id = ?", (self._now(), message_id))

    def release(self, message_id: str) -> None:
        """Gives the id back after a failure, so a resend of the same message is handled again."""
        self._run("DELETE FROM processed WHERE message_id = ?", (message_id,))

    def remember(self, contact: str, phone: str) -> None:
        """Remembers that a phone number belongs to a contact id, so the owner can name the contact by phone."""
        if phone and phone != contact:
            self._run("INSERT OR REPLACE INTO alias (alias, contact) VALUES (?, ?)", (phone, contact))

    def resolve(self, id_or_phone: str) -> str:
        """The contact id for what the owner typed: a known phone number or the id itself."""
        text = str(id_or_phone).strip()
        key = "".join(ch for ch in text if ch.isdigit()) if re.fullmatch(r"[+\d\s().-]+", text) else text
        with self._lock:
            row = self._db.execute("SELECT contact FROM alias WHERE alias = ?", (key,)).fetchone()
        return row[0] if row else key

    def is_handed_off(self, contact: str) -> bool:
        with self._lock:
            return self._db.execute("SELECT 1 FROM handoff WHERE contact = ?", (contact,)).fetchone() is not None

    def hand_off(self, contact: str, reason: str) -> None:
        self._run("INSERT OR REPLACE INTO handoff (contact, reason, at) VALUES (?, ?, ?)", (contact, reason, self._now()))

    def resume(self, contact: str) -> bool:
        """Turns the bot back on for a contact. True when it was handed off."""
        return self._run("DELETE FROM handoff WHERE contact = ?", (contact,)).rowcount == 1

    def handoffs(self) -> List[Dict[str, object]]:
        with self._lock:
            rows = self._db.execute("SELECT contact, reason, at FROM handoff ORDER BY at").fetchall()
        return [{"contact": c, "reason": r, "at": a} for c, r, a in rows]

    def close(self) -> None:
        with self._lock:
            self._db.close()
