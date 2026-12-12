import logging
import re
from contextvars import ContextVar

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

_PII_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?<!\d)(?:\+?84|0)[35789](?:[\s.\-]?\d){8}(?!\d)"), "[REDACTED_PHONE]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[REDACTED_EMAIL]"),
    (re.compile(r"(?<!\d)\d{12}(?!\d)"), "[REDACTED_CCCD]"),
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
_EXCEPTION_FORMATTER = logging.Formatter()
_FACTORY_INSTALLED = False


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
        if record.exc_info and not record.exc_text:
            record.exc_text = _EXCEPTION_FORMATTER.formatException(record.exc_info)
            record.exc_info = None
        if record.exc_text:
            record.exc_text = redact_text(record.exc_text)
        if record.stack_info:
            record.stack_info = redact_text(record.stack_info)
        for key, val in list(record.__dict__.items()):
            if key.lower() in _SECRET_KEYS:
                record.__dict__[key] = "[REDACTED_SECRET]"
            elif isinstance(val, str):
                record.__dict__[key] = redact_text(val)
        return True


def _ensure_filter(target: logging.Handler | logging.Logger) -> None:
    if not any(isinstance(f, PIIRedactionFilter) for f in target.filters):
        target.addFilter(PIIRedactionFilter())


def _install_record_factory() -> None:
    global _FACTORY_INSTALLED
    if _FACTORY_INSTALLED:
        return
    base_factory = logging.getLogRecordFactory()

    def _koma_record_factory(*args: object, **kwargs: object) -> logging.LogRecord:
        record = base_factory(*args, **kwargs)
        if not hasattr(record, "request_id"):
            record.request_id = request_id_ctx.get()
        return record

    logging.setLogRecordFactory(_koma_record_factory)
    _FACTORY_INSTALLED = True


def configure_logging() -> None:
    _install_record_factory()
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter(
                "%(asctime)s %(levelname)s [%(request_id)s] %(name)s %(message)s",
                defaults={"request_id": "-"},
            )
        )
        root.addHandler(handler)
        root.setLevel(logging.INFO)
    for handler in root.handlers:
        _ensure_filter(handler)
    for logger_name in ("uvicorn.error", "asyncpg"):
        sub_logger = logging.getLogger(logger_name)
        _ensure_filter(sub_logger)
        for handler in sub_logger.handlers:
            _ensure_filter(handler)
    logging.getLogger("uvicorn.access").disabled = True
