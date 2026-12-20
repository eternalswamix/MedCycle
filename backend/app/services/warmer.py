"""Background cache pre-warmer so active workspace pages and APIs respond in <10ms."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import threading
import time
import uuid

from app.extensions import read_session
from app.models import Organization, OrganizationMember, Profile, Store
from app.services.auth import AuthenticatedUser
from app.services.cache import is_cache_enabled, read_cache

_WARM_LOCK = threading.Lock()
_RECENT_WARMS: dict[str, float] = {}
_WARM_COOLDOWN_SECONDS = 30.0


def _should_warm(scope_key: str, force: bool = False) -> bool:
    now = time.monotonic()
    with _WARM_LOCK:
        last = _RECENT_WARMS.get(scope_key, 0.0)
        if not force and (now - last < _WARM_COOLDOWN_SECONDS):
            return False
        _RECENT_WARMS[scope_key] = now
        if len(_RECENT_WARMS) > 512:
            cutoff = now - _WARM_COOLDOWN_SECONDS
            stale = [k for k, ts in _RECENT_WARMS.items() if ts < cutoff]
            for k in stale:
                _RECENT_WARMS.pop(k, None)
        return True


def _warm_single_key(app, key: str, loader, fresh_ttl: float = 60.0, stale_ttl: float = 600.0) -> None:
    try:
        with app.app_context():
            status, _ = read_cache.get_swr(key)
            if status == "fresh":
                return
            payload = loader()
            read_cache.set_swr(key, payload, fresh_ttl=fresh_ttl, stale_ttl=stale_ttl)
    except Exception:
        pass


def warm_workspace_caches(
    app,
    org_id: uuid.UUID,
    store_id: uuid.UUID | None = None,
) -> None:
    """Pre-populate core read caches for an organization/store using read_engine."""
    from app.routes.batches import batches_cache_key, fetch_batches_payload
    from app.routes.dashboard import dashboard_cache_key, fetch_dashboard_summary_payload
    from app.routes.medicines import fetch_medicines_payload, medicines_cache_key
    from app.routes.organizations import (
        fetch_audit_logs_payload,
        fetch_stores_payload,
        stores_cache_key,
    )
    from app.routes.risk import (
        fetch_risk_alerts_payload,
        fetch_risk_summary_payload,
        risk_alerts_cache_key,
        risk_summary_cache_key,
    )
    from app.routes.sales import fetch_sales_payload, sales_cache_key
    from app.routes.team import fetch_team_invitations_payload, fetch_team_members_payload

    all_access_member = OrganizationMember(
        organization_id=org_id,
        user_id=uuid.UUID(int=0),
        role="owner",
        all_stores_access=True,
        status="active",
    )

    tasks: list[tuple[str, object, float]] = [
        (dashboard_cache_key(org_id, store_id), lambda: fetch_dashboard_summary_payload(org_id, store_id), 60.0),
        (medicines_cache_key(org_id, store_id), lambda: fetch_medicines_payload(org_id, store_id), 60.0),
        (batches_cache_key(org_id, store_id), lambda: fetch_batches_payload(org_id, store_id), 60.0),
        (risk_summary_cache_key(org_id, store_id), lambda: fetch_risk_summary_payload(org_id, store_id), 60.0),
        (risk_alerts_cache_key(org_id, store_id), lambda: fetch_risk_alerts_payload(org_id, store_id), 60.0),
        (sales_cache_key(org_id, store_id), lambda: fetch_sales_payload(org_id, store_id), 60.0),
        (f"team_members:org:{org_id}", lambda: fetch_team_members_payload(org_id), 60.0),
        (f"team_invitations:org:{org_id}", lambda: fetch_team_invitations_payload(org_id), 60.0),
        (f"audit:org:{org_id}:limit:50", lambda: fetch_audit_logs_payload(org_id, 50), 20.0),
        (
            stores_cache_key(org_id, uuid.UUID(int=0), True, False),
            lambda: fetch_stores_payload(org_id, all_access_member, include_inactive=False),
            60.0,
        ),
        (
            stores_cache_key(org_id, uuid.UUID(int=0), True, True),
            lambda: fetch_stores_payload(org_id, all_access_member, include_inactive=True),
            60.0,
        ),
    ]

    try:
        with ThreadPoolExecutor(max_workers=4, thread_name_prefix="mc-warm") as pool:
            futures = [
                pool.submit(_warm_single_key, app, key, loader, ttl, 600.0)
                for key, loader, ttl in tasks
            ]
            for fut in futures:
                fut.result()
    except RuntimeError:
        pass


def schedule_workspace_warmup(
    app,
    org_id: uuid.UUID,
    store_id: uuid.UUID | None = None,
    force: bool = False,
) -> None:
    """Trigger non-blocking background warm-up if caching is enabled and off cooldown."""
    with app.app_context():
        if app.config.get("TESTING") or not is_cache_enabled():
            return
        uri = str(app.config.get("SQLALCHEMY_DATABASE_URI") or "")
        if uri.startswith("sqlite"):
            return

    scope_key = f"{org_id}:{store_id or 'all'}"
    if not _should_warm(scope_key, force=force):
        return

    threading.Thread(
        target=warm_workspace_caches,
        args=(app, org_id, store_id),
        daemon=True,
        name="mc-ws-warm",
    ).start()


def _warm_user_identity_caches(
    app,
    profile: Profile,
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    warm_user_lists: bool = True,
) -> None:
    from app.routes.auth import _build_me_payload
    from app.routes.organizations import fetch_user_organizations_payload
    from app.services.org_context import _resolve_auth_snapshot_from_db

    auth_user = AuthenticatedUser(
        id=profile.id,
        email=profile.email or "",
        full_name=profile.full_name or "User",
        phone=profile.phone,
        metadata={},
    )
    try:
        with app.app_context():
            if warm_user_lists:
                with read_session() as rdb:
                    me_payload = {"status": "success", "data": _build_me_payload(auth_user, profile, session=rdb)}
                    read_cache.set_swr(f"auth_me:user:{profile.id}", me_payload, fresh_ttl=60.0, stale_ttl=600.0)

                    orgs_payload = fetch_user_organizations_payload(profile.id)
                    read_cache.set_swr(f"orgs_list:user:{profile.id}", orgs_payload, fresh_ttl=60.0, stale_ttl=600.0)

            for sid in (store_id, None):
                snap, _, err_resp = _resolve_auth_snapshot_from_db(
                    user=auth_user,
                    org_id=org_id,
                    store_uuid=sid,
                    require_active_store=False,
                    use_read_session=True,
                )
                if err_resp is None and snap is not None:
                    key = f"permctx:user:{profile.id}:oid:{org_id}:store:{sid or 'default'}"
                    read_cache.set_swr(key, snap, fresh_ttl=120.0, stale_ttl=900.0)
    except Exception:
        pass


def warm_startup_caches(app) -> None:
    """Warm up active organizations, stores, user workspaces, and permission snapshots at startup."""
    try:
        with app.app_context():
            if not is_cache_enabled():
                return
            with read_session() as rdb:
                orgs = (
                    rdb.query(Organization.id)
                    .filter(Organization.is_active.is_(True))
                    .order_by(Organization.created_at.desc())
                    .limit(10)
                    .all()
                )
                org_ids = [row[0] for row in orgs]
                primary_stores: dict[uuid.UUID, uuid.UUID | None] = {}
                member_rows = []
                if org_ids:
                    store_rows = (
                        rdb.query(Store.organization_id, Store.id)
                        .filter(Store.organization_id.in_(org_ids), Store.is_active.is_(True))
                        .order_by(Store.is_primary.desc(), Store.name.asc())
                        .all()
                    )
                    for s_org_id, s_id in store_rows:
                        primary_stores.setdefault(s_org_id, s_id)

                    member_rows = (
                        rdb.query(OrganizationMember, Profile)
                        .join(Profile, OrganizationMember.user_id == Profile.id)
                        .filter(
                            OrganizationMember.organization_id.in_(org_ids),
                            OrganizationMember.status == "active",
                            Profile.is_active.is_(True),
                        )
                        .limit(25)
                        .all()
                    )

        seen_users: set[uuid.UUID] = set()
        user_tasks: list[tuple[Profile, uuid.UUID, uuid.UUID | None, bool]] = []
        for member, profile in member_rows:
            first_for_user = profile.id not in seen_users
            seen_users.add(profile.id)
            user_tasks.append((
                profile,
                member.organization_id,
                primary_stores.get(member.organization_id),
                first_for_user,
            ))

        try:
            # Warm user identity caches (/auth/me, /organizations, permctx) first so login/first requests hit RAM immediately
            with ThreadPoolExecutor(max_workers=6, thread_name_prefix="mc-boot-warm") as pool:
                user_futures = [
                    pool.submit(_warm_user_identity_caches, app, p, oid, sid, warm_lists)
                    for p, oid, sid, warm_lists in user_tasks
                ]
                ws_futures = []
                for oid in org_ids:
                    sid = primary_stores.get(oid)
                    ws_futures.append(pool.submit(warm_workspace_caches, app, oid, sid))
                    if sid is not None:
                        ws_futures.append(pool.submit(warm_workspace_caches, app, oid, None))
                for fut in user_futures + ws_futures:
                    fut.result()
        except RuntimeError:
            pass
    except Exception:
        pass
