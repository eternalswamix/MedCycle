"""Supabase JWT verification and authenticated user context."""

from __future__ import annotations

from dataclasses import dataclass
from functools import wraps
import json
import logging
import threading
import time
from typing import Any
from urllib.parse import urlparse
import uuid

from flask import current_app, g, jsonify, request
import jwt
from jwt import PyJWKSet
import requests

from app.extensions import db, read_session
from app.models import Profile
from app.services.cache import is_cache_enabled, read_cache


@dataclass(frozen=True)
class AuthenticatedUser:
    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    metadata: dict[str, Any]


_jwks_caches_lock = threading.Lock()
_jwks_caches: dict[str, "_JwksCache"] = {}
_logger = logging.getLogger("app")


class _JwksCache:
    """Thread-safe, bounded-timeout JWKS cache that never holds locks over network I/O."""

    def __init__(self, jwks_url: str, lifespan: float = 3600.0, cooldown: float = 30.0) -> None:
        scheme = urlparse(jwks_url).scheme.lower()
        if scheme not in ("http", "https"):
            raise ValueError(f"Unsupported JWKS URI scheme: {scheme!r}")
        self.jwks_url = jwks_url
        self.lifespan = lifespan
        self.cooldown = cooldown
        self._lock = threading.Lock()
        self._keys_by_kid: dict[str, Any] = {}
        self._fetched_at: float = 0.0
        self._last_refresh_attempt: float = 0.0
        self._refresh_event: threading.Event | None = None
        self._refresh_deadline: float = 0.0

    def _fetch_jwks(self) -> dict[str, Any]:
        started = time.monotonic()
        _logger.info("jwks_fetch_start url=%s", self.jwks_url)
        with requests.get(
            self.jwks_url,
            headers={
                "Accept": "application/json",
                "Accept-Encoding": "identity",
                "Connection": "close",
            },
            timeout=(2.5, 4.0),
            allow_redirects=False,
        ) as resp:
            resp.raise_for_status()
            payload = json.loads(resp.content.decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("JWKS endpoint did not return a JSON object")
        jwk_set = PyJWKSet.from_dict(payload)
        parsed: dict[str, Any] = {}
        for jwk_key in jwk_set.keys:
            if getattr(jwk_key, "public_key_use", None) in ("sig", None) and jwk_key.key_id:
                parsed[jwk_key.key_id] = jwk_key.key
        if not parsed:
            raise ValueError("JWKS endpoint did not contain any signing keys")
        _logger.info(
            "jwks_fetch_ok kids=%d elapsed_ms=%.1f",
            len(parsed),
            (time.monotonic() - started) * 1000,
        )
        return parsed

    def refresh(self, force: bool = False) -> dict[str, Any]:
        wait_event: threading.Event | None = None
        my_event: threading.Event | None = None
        now = time.monotonic()

        with self._lock:
            if self._refresh_event is not None and now < self._refresh_deadline:
                wait_event = self._refresh_event
            else:
                if self._refresh_event is not None:
                    self._refresh_event.set()
                    self._refresh_event = None
                fresh = bool(self._keys_by_kid) and (now - self._fetched_at < self.lifespan)
                in_cooldown = (
                    self._last_refresh_attempt > 0
                    and (now - self._last_refresh_attempt < self.cooldown)
                )
                if (not fresh and not in_cooldown) or (force and not in_cooldown):
                    self._last_refresh_attempt = now
                    my_event = threading.Event()
                    self._refresh_event = my_event
                    self._refresh_deadline = now + 8.0

        if wait_event is not None:
            wait_event.wait(timeout=7.0)
            with self._lock:
                return dict(self._keys_by_kid)

        if my_event is None:
            with self._lock:
                return dict(self._keys_by_kid)

        try:
            parsed = self._fetch_jwks()
            with self._lock:
                self._keys_by_kid = parsed
                self._fetched_at = time.monotonic()
                return dict(self._keys_by_kid)
        except Exception as exc:
            _logger.warning("jwks_fetch_failed err_type=%s err=%s", type(exc).__name__, exc)
            raise
        finally:
            with self._lock:
                if self._refresh_event is my_event:
                    self._refresh_event = None
                    self._refresh_deadline = 0.0
                my_event.set()

    def get_signing_key(self, kid: str | None) -> Any:
        if not kid or not isinstance(kid, str):
            raise jwt.InvalidTokenError("Token key identifier (kid) is missing")

        now = time.monotonic()
        with self._lock:
            key = self._keys_by_kid.get(kid)
            is_fresh = bool(self._keys_by_kid) and (now - self._fetched_at < self.lifespan)
        if key is not None and is_fresh:
            return key

        keys = self.refresh(force=(key is None))
        resolved = keys.get(kid)
        if resolved is None:
            raise jwt.InvalidTokenError(f'Unable to find signing key for kid "{kid}"')
        return resolved


def _get_jwks_cache(jwks_url: str) -> _JwksCache:
    with _jwks_caches_lock:
        cache = _jwks_caches.get(jwks_url)
        if cache is None:
            cache = _JwksCache(jwks_url, lifespan=3600.0, cooldown=30.0)
            _jwks_caches[jwks_url] = cache
        return cache


def _auth_error(message: str, code: str = "UNAUTHORIZED", status_code: int = 401):
    return (
        jsonify({
            "status": "error",
            "code": code,
            "message": message,
        }),
        status_code,
    )


def verify_supabase_jwt(token: str) -> tuple[dict[str, Any] | None, str | None]:
    """Verify a Supabase JWT signature, issuer, audience, expiry, and subject.

    Supports both asymmetric JWKS (ES256/RS256/EdDSA via SUPABASE_URL) and
    HS256 (via SUPABASE_JWT_SECRET). Never accepts unverified tokens.
    """
    if not token or len(token) > 8192:
        return None, "Invalid authentication token"

    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError:
        return None, "Malformed authentication token"

    alg = header.get("alg")
    if not alg or alg.lower() == "none":
        return None, "Unsupported token algorithm"

    supabase_url = (current_app.config.get("SUPABASE_URL") or "").strip().rstrip("/")
    jwt_secret = (current_app.config.get("SUPABASE_JWT_SECRET") or "").strip()
    expected_audience = current_app.config.get("SUPABASE_JWT_AUDIENCE", "authenticated")
    expected_issuer = f"{supabase_url}/auth/v1" if supabase_url else None

    decode_kwargs: dict[str, Any] = {
        "audience": expected_audience,
        "leeway": 15,
        "options": {
            "require": ["exp", "sub"],
            "verify_exp": True,
            "verify_iat": True,
            "verify_nbf": True,
            "verify_aud": True,
            "verify_signature": True,
        },
    }
    if expected_issuer:
        decode_kwargs["issuer"] = expected_issuer

    try:
        if alg.startswith("HS"):
            if not jwt_secret:
                return None, "Server JWT verification secret is not configured"
            payload = jwt.decode(
                token,
                jwt_secret,
                algorithms=[alg],
                **decode_kwargs,
            )
        elif alg in ("RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "EdDSA"):
            jwks_url = current_app.config.get("SUPABASE_JWKS_URL") or (
                f"{supabase_url}/auth/v1/.well-known/jwks.json" if supabase_url else None
            )
            custom_public_key = current_app.config.get("SUPABASE_JWT_PUBLIC_KEY")
            if custom_public_key:
                signing_key = custom_public_key
            elif jwks_url:
                jwks_cache = _get_jwks_cache(jwks_url)
                signing_key = jwks_cache.get_signing_key(header.get("kid"))
            else:
                return None, "Server JWKS endpoint is not configured"

            payload = jwt.decode(
                token,
                signing_key,
                algorithms=[alg],
                **decode_kwargs,
            )
        else:
            return None, "Unsupported token signing algorithm"
    except jwt.ExpiredSignatureError:
        return None, "Session expired. Please sign in again."
    except jwt.InvalidAudienceError:
        return None, "Invalid token audience"
    except jwt.InvalidIssuerError:
        return None, "Invalid token issuer"
    except jwt.InvalidTokenError as exc:
        _logger.warning("jwt_invalid_token err_type=%s err=%s", type(exc).__name__, exc)
        return None, "Invalid authentication token"
    except Exception as exc:
        _logger.warning("jwt_verify_error err_type=%s err=%s", type(exc).__name__, exc)
        return None, "Unable to verify authentication token"

    sub = payload.get("sub")
    try:
        uuid.UUID(str(sub))
    except (ValueError, TypeError):
        return None, "Invalid token subject"

    return payload, None


def get_authenticated_user() -> tuple[AuthenticatedUser | None, tuple | None]:
    """Extract and verify the Bearer JWT and return the authenticated user."""
    cached = getattr(request, "_authenticated_user", None)
    if cached is not None:
        return cached, None

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None, _auth_error("Authentication required", code="AUTH_REQUIRED", status_code=401)

    token = auth_header[7:].strip()
    if not token:
        return None, _auth_error("Authentication token is missing", code="AUTH_REQUIRED", status_code=401)

    claims, error_msg = verify_supabase_jwt(token)
    if error_msg is not None or claims is None:
        return None, _auth_error(error_msg or "Invalid authentication token", code="INVALID_TOKEN", status_code=401)

    user_id = uuid.UUID(str(claims["sub"]))

    def _is_profile_active() -> bool:
        with read_session() as rdb:
            row = rdb.query(Profile.is_active).filter(Profile.id == user_id).first()
            return True if row is None else bool(row[0])

    if is_cache_enabled():
        is_active = read_cache.fetch_strict(
            f"user_active:user:{user_id}",
            _is_profile_active,
            ttl_seconds=30.0,
        )
    else:
        is_active = _is_profile_active()

    if not is_active:
        return None, _auth_error("Account is deactivated", code="ACCOUNT_INACTIVE", status_code=403)

    user_meta = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
    pending_meta = user_meta.get("pending_onboarding") if isinstance(user_meta.get("pending_onboarding"), dict) else {}
    email = str(claims.get("email") or user_meta.get("email") or "").strip().lower()
    full_name = str(
        user_meta.get("full_name")
        or pending_meta.get("owner_name")
        or (email.split("@")[0] if email else "User")
    ).strip()[:120]
    phone = str(user_meta.get("phone") or pending_meta.get("phone") or "").strip()[:30] or None

    user = AuthenticatedUser(
        id=user_id,
        email=email,
        full_name=full_name,
        phone=phone,
        metadata=user_meta,
    )
    request._authenticated_user = user
    g.current_user_id = str(user_id)
    return user, None


def warm_jwks_cache(supabase_url: str | None, jwks_url: str | None = None) -> None:
    """Pre-populate the JWKS cache so the first authenticated request has zero JWKS delay."""
    target_url = jwks_url or (
        f"{supabase_url.strip().rstrip('/')}/auth/v1/.well-known/jwks.json"
        if supabase_url
        else None
    )
    if not target_url:
        return
    try:
        cache = _get_jwks_cache(target_url)
        cache.refresh()
    except Exception:
        pass


def ensure_profile_for_user(user: AuthenticatedUser, full_name: str | None = None, phone: str | None = None) -> Profile:
    """Create or fetch the Profile record for a verified Supabase Auth user."""
    profile = db.session.get(Profile, user.id)
    if profile is not None:
        return profile

    resolved_email = user.email
    if not resolved_email:
        raise ValueError("Authenticated user token does not include an email address")

    profile = Profile(
        id=user.id,
        full_name=(full_name or user.full_name or resolved_email.split("@")[0])[:120],
        email=resolved_email[:150],
        phone=(phone or user.phone),
        is_active=True,
    )
    db.session.add(profile)
    db.session.flush()
    return profile


def require_auth(fn):
    """Decorator enforcing verified Supabase JWT authentication."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user, err = get_authenticated_user()
        if err is not None:
            return err
        g.current_user = user
        return fn(*args, **kwargs)
    return wrapper
