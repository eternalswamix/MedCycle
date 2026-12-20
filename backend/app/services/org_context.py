"""Organization and Store authorization context helpers."""

from __future__ import annotations

from contextlib import nullcontext
from dataclasses import dataclass
import uuid
from typing import Tuple

from flask import current_app, g, jsonify, request

from app.extensions import db, read_session
from app.models import Organization, OrganizationMember, Profile, Store, StoreMembership
from app.services.auth import AuthenticatedUser, get_authenticated_user
from app.services.cache import is_cache_enabled, read_cache
from app.services.rbac import get_role_permissions, has_permission


@dataclass(frozen=True)
class TenantContext:
    user: AuthenticatedUser
    organization: Organization
    store: Store | None
    membership: OrganizationMember
    effective_role: str
    permissions: list[str]
    authorized_stores: list[Store]


@dataclass(frozen=True)
class _CachedAuthSnapshot:
    user_id: uuid.UUID
    user_email: str
    user_full_name: str
    user_phone: str | None
    org_id: uuid.UUID
    org_name: str
    org_type: str
    org_registration_mode: str
    store_id: uuid.UUID | None
    store_name: str | None
    store_is_active: bool
    member_role: str
    all_stores_access: bool
    effective_role: str
    permissions: list[str]


def _err(message: str, status_code: int, code: str):
    return (
        jsonify({
            "status": "error",
            "code": code,
            "message": message,
        }),
        status_code,
    )


def get_authorized_stores_for_member(
    organization_id: uuid.UUID,
    member: OrganizationMember,
    include_inactive: bool = False,
    session=None,
) -> list[Store]:
    """Return stores the member is authorized to access within the organization."""
    s = session or db.session
    base_query = s.query(Store).filter(Store.organization_id == organization_id)
    if not include_inactive:
        base_query = base_query.filter(Store.is_active.is_(True))

    if member.all_stores_access:
        return base_query.order_by(Store.is_primary.desc(), Store.name.asc()).all()

    return (
        base_query.join(
            StoreMembership,
            (StoreMembership.store_id == Store.id)
            & (StoreMembership.organization_id == organization_id)
            & (StoreMembership.user_id == member.user_id)
            & (StoreMembership.is_active.is_(True)),
        )
        .order_by(Store.is_primary.desc(), Store.name.asc())
        .all()
    )


def _snapshot_to_context(snap: _CachedAuthSnapshot, user: AuthenticatedUser) -> TenantContext:
    org_obj = Organization(
        id=snap.org_id,
        name=snap.org_name,
        org_type=snap.org_type,
        registration_mode=snap.org_registration_mode,
    )
    store_obj = (
        Store(id=snap.store_id, organization_id=snap.org_id, name=snap.store_name, is_active=snap.store_is_active)
        if snap.store_id is not None
        else None
    )
    member_obj = OrganizationMember(
        organization_id=snap.org_id,
        user_id=snap.user_id,
        role=snap.member_role,
        all_stores_access=snap.all_stores_access,
        status="active",
    )
    resolved_user = AuthenticatedUser(
        id=snap.user_id,
        email=snap.user_email,
        full_name=snap.user_full_name,
        phone=snap.user_phone,
        metadata=user.metadata,
    )
    return TenantContext(
        user=resolved_user,
        organization=org_obj,
        store=store_obj,
        membership=member_obj,
        effective_role=snap.effective_role,
        permissions=snap.permissions,
        authorized_stores=[store_obj] if store_obj else [],
    )


def _resolve_auth_snapshot_from_db(
    user: AuthenticatedUser,
    org_id: uuid.UUID,
    store_uuid: uuid.UUID | None,
    require_active_store: bool,
    use_read_session: bool,
) -> tuple[_CachedAuthSnapshot | None, TenantContext | None, tuple | None]:
    ctx_mgr = read_session() if use_read_session else nullcontext(db.session)
    with ctx_mgr as s:
        if store_uuid is not None:
            row = (
                s.query(
                    Organization,
                    OrganizationMember,
                    Profile,
                    Store,
                    StoreMembership,
                )
                .outerjoin(
                    OrganizationMember,
                    (OrganizationMember.organization_id == Organization.id)
                    & (OrganizationMember.user_id == user.id)
                    & (OrganizationMember.status == "active"),
                )
                .outerjoin(Profile, Profile.id == user.id)
                .outerjoin(
                    Store,
                    (Store.id == store_uuid) & (Store.organization_id == Organization.id),
                )
                .outerjoin(
                    StoreMembership,
                    (StoreMembership.organization_id == Organization.id)
                    & (StoreMembership.store_id == store_uuid)
                    & (StoreMembership.user_id == user.id)
                    & (StoreMembership.is_active.is_(True)),
                )
                .filter(Organization.id == org_id)
                .first()
            )
            if row is None:
                return None, None, _err("Organization not found", 404, "ORGANIZATION_NOT_FOUND")
            organization, member, profile, store, store_membership = row
        else:
            row = (
                s.query(Organization, OrganizationMember, Profile)
                .outerjoin(
                    OrganizationMember,
                    (OrganizationMember.organization_id == Organization.id)
                    & (OrganizationMember.user_id == user.id)
                    & (OrganizationMember.status == "active"),
                )
                .outerjoin(Profile, Profile.id == user.id)
                .filter(Organization.id == org_id)
                .first()
            )
            if row is None:
                return None, None, _err("Organization not found", 404, "ORGANIZATION_NOT_FOUND")
            organization, member, profile = row
            store = None
            store_membership = None

        if not organization.is_active:
            return None, None, _err("Organization not found", 404, "ORGANIZATION_NOT_FOUND")

        if profile is not None and not profile.is_active:
            return None, None, _err("Account is deactivated", 403, "ACCOUNT_INACTIVE")

        if member is None:
            return None, None, _err(
                "You do not have access to this organization",
                403,
                "ORGANIZATION_ACCESS_DENIED",
            )

        resolved_user = user
        if profile is not None:
            resolved_user = AuthenticatedUser(
                id=user.id,
                email=user.email or profile.email,
                full_name=profile.full_name or user.full_name,
                phone=profile.phone or user.phone,
                metadata=user.metadata,
            )

        authorized_stores: list[Store] = []
        resolved_store: Store | None = None

        if store_uuid is not None:
            if store is None:
                return None, None, _err("Store not found for this organization", 404, "STORE_NOT_FOUND")
            if require_active_store and not store.is_active:
                return None, None, _err("Selected store is inactive", 403, "STORE_INACTIVE")
            if not member.all_stores_access and store_membership is None:
                return None, None, _err(
                    "You do not have access to this store",
                    403,
                    "STORE_ACCESS_DENIED",
                )
            resolved_store = store
            authorized_stores = [store]
        else:
            authorized_stores = get_authorized_stores_for_member(organization.id, member, session=s)
            if authorized_stores:
                resolved_store = authorized_stores[0]
                store_membership = (
                    s.query(StoreMembership)
                    .filter(
                        StoreMembership.organization_id == organization.id,
                        StoreMembership.store_id == resolved_store.id,
                        StoreMembership.user_id == user.id,
                        StoreMembership.is_active.is_(True),
                    )
                    .first()
                )
            elif not member.all_stores_access:
                return None, None, _err(
                    "No authorized store assigned to your account in this organization",
                    403,
                    "NO_AUTHORIZED_STORE",
                )

        effective_role = (
            store_membership.role_override
            if store_membership and store_membership.role_override
            else member.role
        )
        permissions = get_role_permissions(effective_role)
        snap = _CachedAuthSnapshot(
            user_id=resolved_user.id,
            user_email=resolved_user.email,
            user_full_name=resolved_user.full_name,
            user_phone=resolved_user.phone,
            org_id=organization.id,
            org_name=organization.name,
            org_type=organization.org_type,
            org_registration_mode=organization.registration_mode,
            store_id=resolved_store.id if resolved_store else None,
            store_name=resolved_store.name if resolved_store else None,
            store_is_active=bool(resolved_store.is_active) if resolved_store else True,
            member_role=member.role,
            all_stores_access=bool(member.all_stores_access),
            effective_role=effective_role,
            permissions=permissions,
        )
        if use_read_session:
            # Return detached lightweight context when using AUTOCOMMIT read session
            context = _snapshot_to_context(snap, resolved_user)
        else:
            context = TenantContext(
                user=resolved_user,
                organization=organization,
                store=resolved_store,
                membership=member,
                effective_role=effective_role,
                permissions=permissions,
                authorized_stores=authorized_stores,
            )
        return snap, context, None


def get_authorized_context(
    required_permission: str | None = None,
    require_active_store: bool = False,
) -> Tuple[TenantContext | None, tuple | None]:
    """Authenticate user, validate X-Organization-Id and X-Store-Id, and enforce RBAC."""
    user, auth_err = get_authenticated_user()
    if auth_err is not None or user is None:
        return None, auth_err

    org_header = request.headers.get("X-Organization-Id")
    if not org_header:
        return None, _err("X-Organization-Id header is required", 400, "MISSING_ORGANIZATION")

    try:
        org_id = uuid.UUID(str(org_header).strip())
    except (ValueError, TypeError, AttributeError):
        return None, _err("Invalid organization UUID", 400, "INVALID_ORGANIZATION")

    store_header = request.headers.get("X-Store-Id")
    store_uuid: uuid.UUID | None = None
    if store_header and store_header.strip():
        try:
            store_uuid = uuid.UUID(store_header.strip())
        except (ValueError, TypeError, AttributeError):
            return None, _err("Invalid store UUID", 400, "INVALID_STORE")

    cache_allowed = is_cache_enabled() and request.method == "GET"
    ctx_cache_key = f"permctx:user:{user.id}:oid:{org_id}:store:{store_uuid or 'default'}"
    if cache_allowed:
        app_obj = current_app._get_current_object()

        def _load_ctx_snapshot():
            snap, _, err_resp = _resolve_auth_snapshot_from_db(
                user=user,
                org_id=org_id,
                store_uuid=store_uuid,
                require_active_store=False,
                use_read_session=True,
            )
            if err_resp is not None or snap is None:
                return err_resp
            return snap

        result = read_cache.swr_fetch(
            ctx_cache_key,
            _load_ctx_snapshot,
            fresh_ttl=120.0,
            stale_ttl=900.0,
            app=app_obj,
        )
        if not isinstance(result, _CachedAuthSnapshot):
            # Do not keep authorization error tuples in cache across requests
            read_cache.invalidate_substring(ctx_cache_key)
            return None, result

        snap = result
        if require_active_store and snap.store_id is not None and not snap.store_is_active:
            return None, _err("Selected store is inactive", 403, "STORE_INACTIVE")
        if required_permission and not has_permission(snap.effective_role, required_permission):
            return None, _err(
                "You do not have permission to perform this action",
                403,
                "FORBIDDEN",
            )
        context = _snapshot_to_context(snap, user)
        g.tenant_context = context
        g.current_org_id = str(snap.org_id)
        g.current_store_id = str(snap.store_id) if snap.store_id else None
        return context, None

    _, context, err_resp = _resolve_auth_snapshot_from_db(
        user=user,
        org_id=org_id,
        store_uuid=store_uuid,
        require_active_store=require_active_store,
        use_read_session=True,
    )
    if err_resp is not None or context is None:
        return None, err_resp

    if required_permission and not has_permission(context.effective_role, required_permission):
        return None, _err(
            "You do not have permission to perform this action",
            403,
            "FORBIDDEN",
        )

    g.tenant_context = context
    g.current_org_id = str(context.organization.id)
    g.current_store_id = str(context.store.id) if context.store else None
    return context, None


def get_validated_organization(
    required_permission: str | None = None,
) -> Tuple[Organization | None, tuple | None]:
    """Validate authentication, org/store membership, and optional permission."""
    context, error_response = get_authorized_context(required_permission=required_permission)
    if error_response is not None or context is None:
        return None, error_response
    return context.organization, None
