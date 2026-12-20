"""Supabase JWT verification and authenticated user context."""

from __future__ import annotations

from dataclasses import dataclass
from functools import wraps
import threading
from typing import Any
import uuid

from flask import current_app, g, jsonify, request
import jwt
from jwt import PyJWKClient

from app.extensions import db
from app.models import Profile


@dataclass(frozen=True)
class AuthenticatedUser:
    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    metadata: dict[str, Any]


_jwk_clients_lock = threading.Lock()
_jwk_clients: dict[str, PyJWKClient] = {}


def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    with _jwk_clients_lock:
        client = _jwk_clients.get(jwks_url)
        if client is None:
            client = PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
            _jwk_clients[jwks_url] = client
        return client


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
                jwk_client = _get_jwk_client(jwks_url)
                signing_key = jwk_client.get_signing_key_from_jwt(token).key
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
    except jwt.InvalidTokenError:
        return None, "Invalid authentication token"
    except Exception:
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
        client = _get_jwk_client(target_url)
        client.get_signing_keys()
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
