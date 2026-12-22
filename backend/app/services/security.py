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

from app.services.india_locations import CITY_STATE_ROWS, INDIAN_STATE_PIN_PREFIXES

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[0-9+\-()\s]{7,25}$")
PIN_CODE_RE = re.compile(r"^[1-9][0-9]{5}$")
GSTIN_RE = re.compile(r"^[0-9A-Z]{15}$")
PERSON_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z\s.'-]{1,19}$")
BUSINESS_NAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9\s.'-]*[A-Za-z0-9.])?$")
STORE_CODE_RE = re.compile(r"^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$")
LICENSE_NUMBER_RE = re.compile(r"^[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)*$")
STREET_ADDRESS_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s,.'/-]*$")
MEDICINE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s.'()+-]*$")
GENERIC_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s.'()+/,-]*$")
STRENGTH_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s./%+-]*$")
CATEGORY_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s&./-]*$")
BATCH_NUMBER_RE = re.compile(r"^[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)*$")
CHANNEL_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s./'-]*$")
NOTES_TEXT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\s.,'/:()-]*$")
COUNTRY_DIAL_CODES = (
    "971", "974", "977", "966", "880",
    "91", "94", "92", "81", "65", "61", "60", "49", "44", "33",
    "1",
)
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
        if record.exc_info:
            payload["exception"] = _redact_text(self.formatException(record.exc_info))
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


def normalize_email(
    value: Any,
    field_name: str = "email",
    *,
    required: bool = False,
) -> tuple[str | None, str | None]:
    """Trim, lowercase, and validate an email string (empty strings become None)."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=150)
    if err:
        return None, err
    if cleaned is None:
        return None, None
    normalized = cleaned.lower()
    if not validate_email_format(normalized):
        return None, f"Invalid {field_name} format"
    return normalized, None


def find_email_conflict(
    email: str | None,
    *,
    check_org: bool = True,
    check_store: bool = True,
    exclude_org_id: uuid.UUID | None = None,
    exclude_store_id: uuid.UUID | None = None,
) -> tuple[str, str] | None:
    """Return (error_code, message) if a normalized email is already assigned to another org or store."""
    if not email:
        return None
    normalized = email.strip().lower()
    if not normalized:
        return None

    from sqlalchemy import func
    from app.extensions import db
    from app.models.organization import Organization
    from app.models.store import Store

    if check_org:
        org_q = db.session.query(Organization.id).filter(func.lower(Organization.email) == normalized)
        if exclude_org_id is not None:
            org_q = org_q.filter(Organization.id != exclude_org_id)
        if org_q.first() is not None:
            return (
                "ORG_EMAIL_ALREADY_EXISTS",
                "This email is already registered to another organization.",
            )

    if check_store:
        store_q = db.session.query(Store.id).filter(func.lower(Store.email) == normalized)
        if exclude_store_id is not None:
            store_q = store_q.filter(Store.id != exclude_store_id)
        if store_q.first() is not None:
            return (
                "STORE_EMAIL_ALREADY_EXISTS",
                "This email is already registered to another shop or store.",
            )

    return None


def validate_and_normalize_phone(
    value: Any,
    field_name: str = "phone",
    *,
    required: bool = False,
) -> tuple[str | None, str | None]:
    """Validate phone with country code + exact 10 local digits and return '+<cc> <10digits>'."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=25)
    if err:
        return None, err
    if cleaned is None:
        return None, None

    trimmed = cleaned.strip()
    if not re.fullmatch(r"[0-9+\-()\s]+", trimmed):
        return None, "Phone number can only contain country code, digits, spaces, or hyphens"

    if trimmed.startswith("+"):
        sep_match = re.match(r"^\+(\d{1,3})[\s-]+(.+)$", trimmed)
        if sep_match:
            cc_digits = sep_match.group(1)
            local_digits = re.sub(r"\D", "", sep_match.group(2))
        else:
            all_digits = re.sub(r"\D", "", trimmed)
            matched_cc = next((cc for cc in COUNTRY_DIAL_CODES if all_digits.startswith(cc)), None)
            if matched_cc is not None:
                cc_digits = matched_cc
                local_digits = all_digits[len(matched_cc):]
            elif len(all_digits) > 10 and len(all_digits) - 10 <= 3:
                cc_digits = all_digits[: len(all_digits) - 10]
                local_digits = all_digits[len(all_digits) - 10 :]
            else:
                return None, "Select a valid country code and enter a 10-digit phone number"
        if len(local_digits) != 10:
            return None, "Phone number must be exactly 10 digits after the country code"
    else:
        digits = re.sub(r"\D", "", trimmed)
        if len(digits) != 10:
            return None, "Phone number must be exactly 10 digits"
        cc_digits = "91"
        local_digits = digits

    if len(set(local_digits)) == 1 or local_digits in {"1234567890", "0123456789"}:
        return None, "Enter a genuine 10-digit phone number"
    if cc_digits == "91" and local_digits[0] not in "6789":
        return None, "Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9"

    return f"+{cc_digits} {local_digits}", None


def validate_phone_details(phone: str | None) -> str | None:
    """Return a clear error message if phone number does not have country code + exact 10 digits."""
    _, err = validate_and_normalize_phone(phone, required=True)
    return err


def validate_phone_format(phone: str | None) -> bool:
    return validate_phone_details(phone) is None


def validate_business_name(
    value: Any,
    field_name: str = "name",
    *,
    required: bool = True,
    min_len: int = 2,
    max_len: int = 50,
) -> tuple[str | None, str | None]:
    """Validate shop/store/organization names and block disallowed special characters."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=min_len, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < min_len:
        return None, f"{field_name} must be at least {min_len} characters"
    if len(normalized) > max_len:
        return None, f"{field_name} must not exceed {max_len} characters"
    if not BUSINESS_NAME_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, dots, hyphens, or apostrophes "
            "(no special characters)"
        )
    if re.search(r"[.'-]{2,}", normalized):
        return None, f"{field_name} cannot contain consecutive punctuation"
    return normalized, None


def validate_store_code(
    value: Any,
    field_name: str = "store_code",
    *,
    required: bool = False,
) -> tuple[str | None, str | None]:
    """Validate store code allowing only letters, numbers, and single hyphens."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=40)
    if err or not cleaned:
        return None, err
    normalized = cleaned.upper()
    if len(normalized) < 2:
        return None, f"{field_name} must be at least 2 characters"
    if not STORE_CODE_RE.match(normalized):
        return None, f"{field_name} can only contain letters, numbers, and hyphens (e.g. BLR-02)"
    return normalized, None


def validate_license_number(
    value: Any,
    field_name: str = "license_number",
    *,
    required: bool = False,
) -> tuple[str | None, str | None]:
    """Validate pharmacy/drug license number allowing only letters, numbers, hyphens, and slashes."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=80)
    if err or not cleaned:
        return None, err
    normalized = cleaned.upper()
    if len(normalized) < 3:
        return None, f"{field_name} must be at least 3 characters"
    if not LICENSE_NUMBER_RE.match(normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, hyphens (-), and slashes (/) "
            "(no spaces or special characters)"
        )
    return normalized, None


def validate_street_address(
    value: Any,
    field_name: str = "address_line1",
    *,
    required: bool = True,
    max_len: int = 70,
) -> tuple[str | None, str | None]:
    """Validate street addresses while blocking disallowed special characters."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=3 if required else 0, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < 3:
        return None, f"{field_name} must be at least 3 characters"
    if len(normalized) > max_len:
        return None, f"{field_name} must not exceed {max_len} characters"
    if not STREET_ADDRESS_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, commas, dots, hyphens, "
            "apostrophes, or slashes (no special characters)"
        )
    if re.search(r"[.,/'-]{2,}", normalized):
        return None, f"{field_name} cannot contain consecutive punctuation"
    return normalized, None


def validate_medicine_name(
    value: Any,
    field_name: str = "name",
    *,
    required: bool = True,
    max_len: int = 150,
) -> tuple[str | None, str | None]:
    """Validate brand/display medicine names and block disallowed special characters."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=2 if required else 0, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < 2:
        return None, f"{field_name} must be at least 2 characters"
    if not MEDICINE_NAME_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, dots, hyphens, pluses, "
            "apostrophes, or parentheses (no special characters)"
        )
    return normalized, None


def validate_generic_name(
    value: Any,
    field_name: str = "generic_name",
    *,
    required: bool = True,
    max_len: int = 150,
) -> tuple[str | None, str | None]:
    """Validate generic salt composition names and block disallowed special characters."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=2 if required else 0, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < 2:
        return None, f"{field_name} must be at least 2 characters"
    if not GENERIC_NAME_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, and standard salt separators "
            "(+ / - , . parentheses; no special characters)"
        )
    return normalized, None


def validate_strength(
    value: Any,
    field_name: str = "strength",
    *,
    required: bool = True,
    max_len: int = 50,
) -> tuple[str | None, str | None]:
    """Validate dosage strength values (e.g. 650mg, 40mg/30mg, 0.5%) cleanly."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=1 if required else 0, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if not STRENGTH_RE.match(normalized) or not re.search(r"[A-Za-z0-9]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, dots, slashes, %, +, or - "
            "(no special characters)"
        )
    return normalized, None


def validate_category_name(
    value: Any,
    field_name: str = "category",
    *,
    required: bool = False,
    max_len: int = 60,
) -> tuple[str | None, str | None]:
    """Validate therapeutic category names and block disallowed special characters."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < 2:
        return None, f"{field_name} must be at least 2 characters"
    if not CATEGORY_NAME_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, &, ., -, or / "
            "(no special characters)"
        )
    return normalized, None


def validate_batch_number(
    value: Any,
    field_name: str = "batch_number",
    *,
    required: bool = True,
) -> tuple[str | None, str | None]:
    """Validate batch numbers allowing only letters, numbers, hyphens, and slashes."""
    cleaned, err = clean_str(value, field_name, required=required, min_len=1 if required else 0, max_len=80)
    if err or not cleaned:
        return None, err
    normalized = cleaned.upper()
    if not BATCH_NUMBER_RE.match(normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, hyphens (-), and slashes (/) "
            "(no spaces or special characters)"
        )
    return normalized, None


def validate_channel_name(
    value: Any,
    field_name: str = "department_or_channel",
    *,
    required: bool = False,
    max_len: int = 80,
) -> tuple[str | None, str | None]:
    """Validate ward or sales channel labels and block special characters."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if len(normalized) < 2:
        return None, f"{field_name} must be at least 2 characters"
    if not CHANNEL_NAME_RE.match(normalized) or not re.search(r"[A-Za-z]", normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, hyphens, slashes, dots, "
            "or apostrophes (no special characters)"
        )
    return normalized, None


def validate_notes_text(
    value: Any,
    field_name: str = "notes",
    *,
    required: bool = False,
    max_len: int = 500,
) -> tuple[str | None, str | None]:
    """Validate transaction notes while blocking disallowed special symbols."""
    cleaned, err = clean_str(value, field_name, required=required, max_len=max_len)
    if err or not cleaned:
        return None, err
    normalized = " ".join(cleaned.split())
    if not NOTES_TEXT_RE.match(normalized):
        return None, (
            f"{field_name} can only contain letters, numbers, spaces, and basic punctuation "
            "(. , - / : ' parentheses; no special characters)"
        )
    return normalized, None


def validate_person_name(value: Any, field_name: str = "full_name") -> tuple[str | None, str | None]:
    """Validate and clean a person/owner name (2 to 20 characters, alphabetic)."""
    cleaned, err = clean_str(value, field_name, required=True, min_len=2, max_len=20)
    if err or not cleaned:
        return None, err
    if not PERSON_NAME_RE.match(cleaned):
        return None, f"{field_name} can only contain letters, spaces, dots, hyphens, or apostrophes"
    return cleaned, None


def validate_pin_code_format(pin_code: str | None, state: str | None = None) -> bool:
    return validate_pin_code_details(pin_code, state=state) is None


def validate_gstin_format(gstin: str | None) -> bool:
    return bool(gstin and GSTIN_RE.match(gstin.upper()))


PLACE_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z\s.'&-]{1,99}$")
BLOCKED_PLACE_WORDS = frozenset({
    "abc",
    "abcd",
    "admin",
    "asdf",
    "asdfg",
    "blabla",
    "demo",
    "fake",
    "kuchbhi",
    "none",
    "null",
    "qwerty",
    "random",
    "sample",
    "test",
    "testing",
    "unknown",
    "xyz",
})

BLOCKED_PIN_CODES = frozenset({
    "123456",
    "654321",
    "111111",
    "222222",
    "333333",
    "444444",
    "555555",
    "666666",
    "777777",
    "888888",
    "999999",
})

STATE_ALIASES: dict[str, str] = {
    "orissa": "Odisha",
    "pondicherry": "Puducherry",
    "new delhi": "Delhi",
    "nct of delhi": "Delhi",
    "uttaranchal": "Uttarakhand",
    "jammu & kashmir": "Jammu and Kashmir",
    "andaman & nicobar": "Andaman and Nicobar Islands",
    "andaman & nicobar islands": "Andaman and Nicobar Islands",
    "daman & diu": "Dadra and Nagar Haveli and Daman and Diu",
    "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
    "dadra & nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
    "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
}

NORMALIZED_STATE_MAP: dict[str, str] = {
    **{k.lower(): k for k in INDIAN_STATE_PIN_PREFIXES},
    **STATE_ALIASES,
}

NORMALIZED_CITY_MAP: dict[str, tuple[str, str]] = {}
for _city_name, _state_name, _aliases in CITY_STATE_ROWS:
    NORMALIZED_CITY_MAP[_city_name.lower()] = (_city_name, _state_name)
    for _alias in _aliases:
        NORMALIZED_CITY_MAP[_alias.lower()] = (_city_name, _state_name)


def validate_indian_city(value: str | None, state: str | None = None) -> tuple[str | None, str | None]:
    """Validate and canonicalize a city against the curated Indian cities directory."""
    if not value:
        return None, "city is required"
    key = " ".join(value.strip().split()).lower()
    entry = NORMALIZED_CITY_MAP.get(key)
    if entry is None:
        return None, "Select a valid city from the supported Indian cities list"
    canonical_city, expected_state = entry
    if state:
        canonical_state, state_err = validate_indian_state(state)
        if state_err:
            return None, state_err
        if canonical_state != expected_state:
            return None, f"{canonical_city} is in {expected_state}, not {canonical_state}"
    return canonical_city, None


def validate_indian_state(value: str | None) -> tuple[str | None, str | None]:
    """Validate and canonicalize an Indian State or Union Territory name."""
    if not value:
        return None, "state is required"
    key = " ".join(value.strip().split()).lower()
    canonical = NORMALIZED_STATE_MAP.get(key)
    if canonical is None:
        return None, "Enter a valid Indian state or union territory name"
    return canonical, None


def validate_pin_code_details(pin_code: str | None, state: str | None = None) -> str | None:
    """Return error message if pin_code is malformed, dummy, or mismatches the Indian state prefix."""
    if not pin_code:
        return "Valid 6-digit PIN code is required"
    trimmed = pin_code.strip()
    if not PIN_CODE_RE.match(trimmed):
        return "Enter a valid 6-digit Indian PIN code"
    if trimmed in BLOCKED_PIN_CODES or re.fullmatch(r"(\d)\1{5}", trimmed):
        return "Enter a genuine 6-digit PIN code"
    if state:
        canonical = NORMALIZED_STATE_MAP.get(" ".join(state.strip().split()).lower())
        if canonical:
            allowed_prefixes = INDIAN_STATE_PIN_PREFIXES.get(canonical)
            if allowed_prefixes and trimmed[:2] not in allowed_prefixes:
                return f"PIN code {trimmed} does not match {canonical}"
    return None


def validate_place_name(value: str | None) -> bool:
    """Validate that a city or state name contains letters only and rejects junk placeholders."""
    if not value:
        return False
    normalized = " ".join(value.strip().split())
    if not PLACE_NAME_RE.match(normalized):
        return False
    lower = normalized.lower()
    if lower in BLOCKED_PLACE_WORDS:
        return False
    if re.search(r"(.)\1{2,}", lower):
        return False
    tokens = [t for t in re.split(r"[\s-]+", lower) if t]
    for token in tokens:
        if len(token) >= 4 and not re.search(r"[aeiouy]", token):
            return False
    return True
