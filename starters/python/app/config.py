"""Settings, read from environment variables only."""

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Optional

DEFAULT_INSTRUCTIONS = Path(__file__).resolve().parent.parent.parent.parent / "agent" / "instructions.md"
MAX_WINDOW_SECONDS = 23 * 3600  # the customer service window is 24 hours; keep an hour of margin

DEFAULT_HANDOFF_MESSAGE = "I am passing you to a member of our team, who will reply here as soon as possible."

# Words that mean "I want a person". Matched at the start of a word, case insensitive.
DEFAULT_HANDOFF_KEYWORDS = (
    "human", "real person", "live agent", "representative", "speak to someone", "talk to someone",
    "atendente", "pessoa real", "pessoa de verdade", "falar com alguem", "falar com alguém",
    "asesor", "persona real", "hablar con alguien", "agente humano",
)


def _positive_int(value: Optional[str], fallback: int) -> int:
    try:
        number = int(value or "")
    except ValueError:
        return fallback
    return number if number > 0 else fallback


@dataclass(frozen=True)
class Config:
    api_url: str
    api_key: str
    webhook_secret: str
    from_number: str
    phone_number_id: str
    model: str
    effort: str
    max_tokens: int
    instructions_file: Path
    history_turns: int
    db_path: str
    max_age_seconds: int
    handoff_message: str
    handoff_notify_url: str
    handoff_keywords: tuple
    admin_token: str
    port: int
    host: str


def load_dotenv(path: str = ".env") -> None:
    """Loads KEY=value lines of a .env file into os.environ, without overriding what is already set."""
    try:
        lines = Path(path).read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


def load_config(env: Optional[Mapping[str, str]] = None) -> Config:
    """Builds the configuration. Raises ValueError when a required variable is missing."""
    env = os.environ if env is None else env

    def need(name: str) -> str:
        if not env.get(name):
            raise ValueError(f"Missing environment variable {name}")
        return env[name]

    keywords = tuple(k.strip().lower() for k in (env.get("HANDOFF_KEYWORDS") or "").split(",") if k.strip())
    return Config(
        api_url=(env.get("ZAPCLAW_API_URL") or "https://api.zapclaw.app").rstrip("/"),
        api_key=need("ZAPCLAW_API_KEY"),
        webhook_secret=need("ZAPCLAW_WEBHOOK_SECRET"),
        from_number="".join(ch for ch in (env.get("ZAPCLAW_FROM") or "") if ch.isdigit()),
        phone_number_id=env.get("ZAPCLAW_PHONE_NUMBER_ID") or "",
        model=env.get("AGENT_MODEL") or "claude-sonnet-5-5",
        effort=env.get("AGENT_EFFORT") or "low",
        max_tokens=_positive_int(env.get("AGENT_MAX_TOKENS"), 1024),
        instructions_file=Path(env.get("AGENT_INSTRUCTIONS_FILE") or DEFAULT_INSTRUCTIONS),
        history_turns=_positive_int(env.get("HISTORY_TURNS"), 10),
        db_path=env.get("DB_PATH") or ":memory:",
        max_age_seconds=min(_positive_int(env.get("MAX_MESSAGE_AGE_SECONDS"), 3600), MAX_WINDOW_SECONDS),
        handoff_message=env.get("HANDOFF_MESSAGE") or DEFAULT_HANDOFF_MESSAGE,
        handoff_notify_url=env.get("HANDOFF_NOTIFY_URL") or "",
        handoff_keywords=keywords or DEFAULT_HANDOFF_KEYWORDS,
        admin_token=env.get("ADMIN_TOKEN") or "",
        port=_positive_int(env.get("PORT"), 3000),
        host=env.get("HOST") or "127.0.0.1",
    )


def read_instructions(path: Path) -> str:
    """Reads the instructions file; refuses an empty one."""
    text = Path(path).read_text(encoding="utf-8").strip()
    if not text:
        raise ValueError(f"The instructions file is empty: {path}")
    return text
