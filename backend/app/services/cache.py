"""Thread-safe in-memory TTL cache scoped strictly by user, organization, and store."""

from __future__ import annotations

import threading
import time
from typing import Any

from flask import current_app, has_request_context, request


class TenantTTLCache:
    """In-memory Stale-While-Revalidate (SWR) TTL cache with tenant/user invalidation."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        # key -> (fresh_until, stale_until, value)
        self._store: dict[str, tuple[float, float, Any]] = {}
        self._refreshing: set[str] = set()
        self._invalidations: list[tuple[float, str]] = []
        self._cleared_at: float = 0.0

    def get(self, key: str) -> tuple[bool, Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return False, None
            fresh_until, stale_until, value = entry
            if now >= stale_until:
                self._store.pop(key, None)
                return False, None
            if now >= fresh_until:
                return False, None
            return True, value

    def get_swr(self, key: str) -> tuple[str, Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return "miss", None
            fresh_until, stale_until, value = entry
            if now >= stale_until:
                self._store.pop(key, None)
                return "miss", None
            if now >= fresh_until:
                return "stale", value
            return "fresh", value

    def set(self, key: str, value: Any, ttl_seconds: float = 30.0) -> None:
        self.set_swr(key, value, fresh_ttl=ttl_seconds, stale_ttl=max(ttl_seconds * 10.0, 600.0))

    def set_swr(
        self,
        key: str,
        value: Any,
        fresh_ttl: float = 45.0,
        stale_ttl: float = 600.0,
    ) -> None:
        now = time.monotonic()
        fresh_until = now + fresh_ttl
        stale_until = now + max(stale_ttl, fresh_ttl)
        with self._lock:
            self._evict_if_large()
            self._store[key] = (fresh_until, stale_until, value)

    def _was_invalidated_since(self, key: str, started_at: float) -> bool:
        if self._cleared_at >= started_at:
            return True
        for inv_time, token in self._invalidations:
            if inv_time >= started_at and token in key:
                return True
        return False

    def swr_fetch(
        self,
        key: str,
        loader,
        *,
        fresh_ttl: float = 45.0,
        stale_ttl: float = 600.0,
        app=None,
    ) -> Any:
        """Serve fresh or stale data immediately (<1ms) and refresh stale data asynchronously."""
        if not is_cache_enabled():
            return loader()

        status, cached = self.get_swr(key)
        if status == "fresh":
            return cached

        if status == "stale":
            should_spawn = False
            with self._lock:
                if key not in self._refreshing:
                    self._refreshing.add(key)
                    should_spawn = True
            if should_spawn:
                def _bg_refresh() -> None:
                    started_at = time.monotonic()
                    try:
                        if app is not None:
                            with app.app_context():
                                value = loader()
                        else:
                            value = loader()
                        now = time.monotonic()
                        with self._lock:
                            if not self._was_invalidated_since(key, started_at):
                                self._store[key] = (
                                    now + fresh_ttl,
                                    now + max(stale_ttl, fresh_ttl),
                                    value,
                                )
                    except Exception:
                        pass
                    finally:
                        with self._lock:
                            self._refreshing.discard(key)

                threading.Thread(target=_bg_refresh, daemon=True, name="swr-refresh").start()
            return cached

        started_at = time.monotonic()
        value = loader()
        now = time.monotonic()
        with self._lock:
            if not self._was_invalidated_since(key, started_at):
                self._store[key] = (
                    now + fresh_ttl,
                    now + max(stale_ttl, fresh_ttl),
                    value,
                )
        return value

    def fetch_strict(
        self,
        key: str,
        loader,
        *,
        ttl_seconds: float = 30.0,
    ) -> Any:
        """Serve cached data only while fresh (never serve expired/stale security context)."""
        if not is_cache_enabled():
            return loader()

        hit, cached = self.get(key)
        if hit:
            return cached

        started_at = time.monotonic()
        value = loader()
        now = time.monotonic()
        with self._lock:
            if not self._was_invalidated_since(key, started_at):
                fresh_until = now + ttl_seconds
                self._store[key] = (fresh_until, fresh_until, value)
        return value

    def _record_invalidation(self, token: str) -> None:
        now = time.monotonic()
        self._invalidations.append((now, token))
        if len(self._invalidations) > 256:
            self._invalidations = self._invalidations[-128:]

    def _evict_if_large(self) -> None:
        if len(self._store) > 5000:
            now = time.monotonic()
            expired = [k for k, (_, stale_until, _) in self._store.items() if stale_until <= now]
            for k in expired:
                self._store.pop(k, None)

    def invalidate_substring(self, token: str) -> None:
        with self._lock:
            self._record_invalidation(token)
            keys = [k for k in self._store if token in k]
            for k in keys:
                self._store.pop(k, None)

    def clear(self) -> None:
        with self._lock:
            self._cleared_at = time.monotonic()
            self._store.clear()
            self._refreshing.clear()


read_cache = TenantTTLCache()


def is_cache_enabled() -> bool:
    if current_app.config.get("TESTING") and not current_app.config.get("FORCE_READ_CACHE_IN_TESTS"):
        return False
    if not current_app.config.get("READ_CACHE_ENABLED", True):
        return False
    if has_request_context() and request.args.get("fresh") == "1":
        return False
    return True


def invalidate_org_cache(organization_id: Any) -> None:
    if organization_id is not None:
        read_cache.invalidate_substring(f"org:{organization_id}")


def invalidate_authz_cache(organization_id: Any) -> None:
    if organization_id is not None:
        read_cache.invalidate_substring(f"oid:{organization_id}")


def invalidate_user_cache(user_id: Any) -> None:
    if user_id is not None:
        read_cache.invalidate_substring(f"user:{user_id}")
