import logging
import re
from contextvars import ContextVar

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

_PII_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?:\+84|0)[35789]\d{8}"), "[REDACTED_PHONE]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[REDACTED_EMAIL]"),
    (re.compile(r"\b\d{12}\b"), "[REDACTED_CCCD]"),
    (re.compile(r"Bearer\s+[A-Za-z0-9._-]+", re.IGNORECASE), "Bearer [REDACTED_TOKEN]"),
    (re.compile(r"postgresql(?:\+\w+)?://[^@\s]+@"), "postgresql://[REDACTED]@"),
)
_SECRET_KEYS = {
    "x-admin-secret",
    "x-payos-signature",
    "authorization",
    "cookie",
    "password",
    "refresh_token",
    "access_token",
}


def redact_text(value: str) -> str:
    result = value
    for pattern, replacement in _PII_PATTERNS:
        result = pattern.sub(replacement, result)
    return result


class PIIRedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_ctx.get()
        record.msg = redact_text(record.getMessage())
        record.args = ()
        if record.exc_text:
            record.exc_text = redact_text(record.exc_text)
        for key, val in list(record.__dict__.items()):
            if key.lower() in _SECRET_KEYS:
                record.__dict__[key] = "[REDACTED_SECRET]"
            elif isinstance(val, str):
                record.__dict__[key] = redact_text(val)
        return True


def _ensure_filter(target: logging.Handler | logging.Logger) -> None:
    if not any(isinstance(f, PIIRedactionFilter) for f in target.filters):
        target.addFilter(PIIRedactionFilter())


def configure_logging() -> None:
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s %(levelname)s [%(request_id)s] %(name)s %(message)s",
        )
    for handler in root.handlers:
        _ensure_filter(handler)
    for logger_name in ("uvicorn.error", "asyncpg"):
        _ensure_filter(logging.getLogger(logger_name))
    logging.getLogger("uvicorn.access").disabled = True
