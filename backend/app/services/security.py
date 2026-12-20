"""Security utilities: input validation, rate limiting, and structured logging."""

from __future__ import annotations

from collections import deque
from datetime import date
from decimal import Decimal, InvalidOperation
import json
import logging
import re
import threading
import time
from typing import Any
import uuid

from flask import g, jsonify, request

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[0-9+\-()\s]{7,20}$")
PIN_CODE_RE = re.compile(r"^[A-Za-z0-9\-\s]{4,12}$")
GSTIN_RE = re.compile(r"^[0-9A-Z]{15}$")
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
SENSITIVE_KEYS = frozenset({
    "authorization",
    "password",
    "password_hash",
    "secret",
    "secret_key",
    "token",
    "access_token",
    "refresh_token",
    "supabase_service_role_key",
    "supabase_jwt_secret",
    "database_url",
})


class RedactingJsonFormatter(logging.Formatter):
    """Structured JSON log formatter that redacts sensitive fields."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "message": _redact_text(record.getMessage()),
        }
        extra = getattr(record, "structured", None)
        if isinstance(extra, dict):
            for k, v in extra.items():
                if str(k).lower() in SENSITIVE_KEYS:
                    payload[k] = "[REDACTED]"
                else:
                    payload[k] = v
        return json.dumps(payload, default=str)


def _redact_text(text_val: str) -> str:
    # Mask Bearer tokens or postgres connection strings if accidentally formatted.
    text_val = re.sub(r"Bearer\s+[A-Za-z0-9\-_\.]+", "Bearer [REDACTED]", text_val)
    text_val = re.sub(r"postgres(?:ql)?(?:\+psycopg2)?://[^\s]+", "postgresql://[REDACTED]", text_val)
    return text_val


def configure_logging(app) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(RedactingJsonFormatter())
    app.logger.handlers.clear()
    app.logger.addHandler(handler)
    app.logger.setLevel(logging.INFO if not app.debug else logging.DEBUG)
    app.logger.propagate = False


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def check(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets.get(key)
            if q is None:
                q = deque()
                self._buckets[key] = q
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                return False, retry_after
            q.append(now)
            # Prune stale keys periodically to bound memory.
            if len(self._buckets) > 10000:
                stale = [k for k, dq in self._buckets.items() if not dq or dq[-1] <= cutoff]
                for k in stale[:2000]:
                    self._buckets.pop(k, None)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def apply_rate_limit(bucket_prefix: str, limit: int, window_seconds: int, app) -> tuple | None:
    if not app.config.get("RATELIMIT_ENABLED", True):
        return None
    forwarded = request.headers.get("X-Forwarded-For")
    client_ip = forwarded.split(",")[0].strip() if forwarded else (request.remote_addr or "unknown")
    user_id = getattr(g, "current_user_id", None)
    identity = f"{client_ip}:{user_id}" if user_id else client_ip
    allowed, retry_after = rate_limiter.check(
        f"{bucket_prefix}:{identity}", limit=limit, window_seconds=window_seconds
    )
    if not allowed:
        resp = jsonify({
            "status": "error",
            "code": "RATE_LIMITED",
            "message": "Too many requests. Please wait before retrying.",
        })
        resp.status_code = 429
        resp.headers["Retry-After"] = str(retry_after)
        return resp
    return None


def clean_str(
    value: Any,
    field_name: str,
    *,
    required: bool = False,
    min_len: int = 0,
    max_len: int = 255,
) -> tuple[str | None, str | None]:
    if value is None:
        if required:
            return None, f"{field_name} is required"
        return None, None
    if not isinstance(value, str):
        return None, f"{field_name} must be a string"
    cleaned = CONTROL_CHARS_RE.sub("", value).strip()
    if not cleaned:
        if required:
            return None, f"{field_name} is required"
        return None, None
    if len(cleaned) < min_len:
        return None, f"{field_name} must be at least {min_len} characters"
    if len(cleaned) > max_len:
        return None, f"{field_name} must not exceed {max_len} characters"
    return cleaned, None


def parse_uuid_value(value: Any, field_name: str) -> tuple[uuid.UUID | None, str | None]:
    if value is None or str(value).strip() == "":
        return None, f"{field_name} is required"
    try:
        return uuid.UUID(str(value).strip()), None
    except (ValueError, TypeError, AttributeError):
        return None, f"Invalid {field_name} UUID"


def parse_strict_int(
    value: Any,
    field_name: str,
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> tuple[int | None, str | None]:
    if isinstance(value, bool):
        return None, f"{field_name} must be an integer"
    if isinstance(value, float) and not value.is_integer():
        return None, f"{field_name} must be a whole number"
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped or not re.fullmatch(r"-?\d+", stripped):
            return None, f"{field_name} must be an integer"
        parsed = int(stripped)
    elif isinstance(value, (int, float)):
        parsed = int(value)
    else:
        return None, f"{field_name} must be an integer"

    if minimum is not None and parsed < minimum:
        return None, f"{field_name} must be at least {minimum}"
    if maximum is not None and parsed > maximum:
        return None, f"{field_name} must not exceed {maximum}"
    return parsed, None


def parse_decimal_value(
    value: Any,
    field_name: str,
    *,
    minimum: Decimal | None = Decimal("0"),
    maximum: Decimal | None = None,
) -> tuple[Decimal | None, str | None]:
    if isinstance(value, bool):
        return None, f"{field_name} must be a number"
    try:
        dec = Decimal(str(value).strip())
    except (InvalidOperation, ValueError, TypeError, AttributeError):
        return None, f"Invalid {field_name} value"
    if not dec.is_finite():
        return None, f"Invalid {field_name} value"
    if minimum is not None and dec < minimum:
        return None, f"{field_name} must be at least {minimum}"
    if maximum is not None and dec > maximum:
        return None, f"{field_name} must not exceed {maximum}"
    return dec, None


def parse_iso_date(value: Any, field_name: str) -> tuple[date | None, str | None]:
    if value is None or str(value).strip() == "":
        return None, f"{field_name} is required"
    try:
        return date.fromisoformat(str(value).strip()), None
    except (ValueError, TypeError):
        return None, f"Invalid {field_name} format (expected YYYY-MM-DD)"


def validate_email_format(email: str | None) -> bool:
    return bool(email and len(email) <= 150 and EMAIL_RE.match(email))


def validate_phone_format(phone: str | None) -> bool:
    return bool(phone and PHONE_RE.match(phone))


def validate_pin_code_format(pin_code: str | None) -> bool:
    return bool(pin_code and PIN_CODE_RE.match(pin_code))


def validate_gstin_format(gstin: str | None) -> bool:
    return bool(gstin and GSTIN_RE.match(gstin.upper()))
