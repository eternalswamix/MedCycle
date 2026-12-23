"""Authentication, profile, and multi-tenant onboarding routes."""

from __future__ import annotations

from datetime import datetime, timezone
import uuid
from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db, read_session
from app.models import (
    Invitation,
    Organization,
    OrganizationMember,
    Profile,
    Store,
    StoreMembership,
)
from app.services.auth import ensure_profile_for_user, require_auth
from app.services.cache import (
    invalidate_authz_cache,
    invalidate_org_cache,
    invalidate_user_cache,
    read_cache,
)
from app.services.rbac import get_role_permissions, record_audit_log
from app.services.warmer import schedule_workspace_warmup
from app.services.security import (
    apply_rate_limit,
    clean_str,
    find_email_conflict,
    normalize_email,
    parse_uuid_value,
    validate_and_normalize_phone,
    validate_business_name,
    validate_email_format,
    validate_gstin_format,
    validate_indian_city,
    validate_indian_state,
    validate_license_number,
    validate_person_name,
    validate_phone_details,
    validate_phone_format,
    validate_pin_code_details,
    validate_pin_code_format,
    validate_place_name,
    validate_store_code,
    validate_street_address,
)

auth_bp = Blueprint("auth", __name__)

VALID_ORG_TYPES = frozenset({"pharmacy", "hospital", "pharmacy_chain", "clinic"})
VALID_STORE_TYPES = frozenset(
    {"retail_pharmacy", "hospital_pharmacy", "warehouse", "clinic_dispensary"}
)
VALID_REG_MODES = frozenset({"single_pharmacy", "multi_store"})


def _serialize_store(
    store: Store,
    *,
    role_override: str | None = None,
    member_role: str | None = None,
) -> dict:
    payload = {
        "id": str(store.id),
        "organization_id": str(store.organization_id),
        "name": store.name,
        "store_code": store.store_code,
        "store_type": store.store_type,
        "phone": store.phone,
        "email": store.email,
        "address_line1": store.address_line1,
        "address_line2": store.address_line2,
        "city": store.city,
        "state": store.state,
        "pin_code": store.pin_code,
        "gstin": store.gstin,
        "license_number": store.license_number,
        "is_primary": bool(store.is_primary),
        "is_active": bool(store.is_active),
        "created_at": store.created_at.isoformat() if store.created_at else None,
    }
    if member_role is not None or role_override is not None:
        effective_role = role_override or member_role
        payload["role_override"] = role_override
        payload["effective_role"] = effective_role
        payload["permissions"] = get_role_permissions(effective_role)
    return payload


def _serialize_org_membership(
    org: Organization,
    member: OrganizationMember,
    stores: list[Store],
    store_role_overrides: dict[uuid.UUID, str | None] | None = None,
) -> dict:
    overrides = store_role_overrides or {}
    return {
        "id": str(org.id),
        "name": org.name,
        "org_type": org.org_type,
        "registration_mode": org.registration_mode,
        "is_multi_store": org.registration_mode == "multi_store",
        "is_single_pharmacy": org.registration_mode == "single_pharmacy",
        "phone": org.phone,
        "email": org.email,
        "address_line1": org.address_line1,
        "address_line2": org.address_line2,
        "city": org.city,
        "state": org.state,
        "pin_code": org.pin_code,
        "gstin": org.gstin,
        "license_number": org.license_number,
        "is_active": bool(org.is_active),
        "role": member.role,
        "all_stores_access": bool(member.all_stores_access),
        "permissions": get_role_permissions(member.role),
        "stores": [
            _serialize_store(
                store,
                role_override=overrides.get(store.id),
                member_role=member.role,
            )
            for store in stores
        ],
        "created_at": org.created_at.isoformat() if org.created_at else None,
    }


def load_user_org_memberships_and_stores(user_id: uuid.UUID, session=None) -> list[dict]:
    """Load active organization memberships and authorized stores (including store role overrides)."""
    s = session or db.session
    memberships = (
        s.query(OrganizationMember, Organization)
        .join(Organization, OrganizationMember.organization_id == Organization.id)
        .filter(
            OrganizationMember.user_id == user_id,
            OrganizationMember.status == "active",
            Organization.is_active.is_(True),
        )
        .order_by(Organization.name.asc())
        .all()
    )
    if not memberships:
        return []

    org_ids = [org.id for _, org in memberships]
    stores_by_org: dict[uuid.UUID, list[Store]] = {oid: [] for oid in org_ids}
    all_stores = (
        s.query(Store)
        .filter(Store.organization_id.in_(org_ids), Store.is_active.is_(True))
        .order_by(Store.is_primary.desc(), Store.name.asc())
        .all()
    )
    all_access_by_org = {m.organization_id: bool(m.all_stores_access) for m, _ in memberships}
    store_memberships = (
        s.query(StoreMembership)
        .filter(
            StoreMembership.organization_id.in_(org_ids),
            StoreMembership.user_id == user_id,
            StoreMembership.is_active.is_(True),
        )
        .all()
    )
    member_store_ids = {sm.store_id for sm in store_memberships}
    role_overrides = {sm.store_id: sm.role_override for sm in store_memberships if sm.role_override}

    for store_row in all_stores:
        if all_access_by_org.get(store_row.organization_id) or store_row.id in member_store_ids:
            stores_by_org.setdefault(store_row.organization_id, []).append(store_row)

    return [
        _serialize_org_membership(
            org,
            member,
            stores_by_org.get(org.id, []),
            store_role_overrides=role_overrides,
        )
        for member, org in memberships
    ]


def _build_me_payload(user, profile: Profile | None, session=None) -> dict:
    s = session or db.session
    org_list = load_user_org_memberships_and_stores(user.id, session=s)

    now = datetime.now(timezone.utc)
    pending_invites = []
    if user.email:
        invite_rows = (
            s.query(Invitation, Organization)
            .join(Organization, Invitation.organization_id == Organization.id)
            .filter(
                func.lower(Invitation.email) == user.email.lower(),
                Invitation.status == "pending",
            )
            .order_by(Invitation.created_at.desc())
            .all()
        )
        for inv, org in invite_rows:
            exp = inv.expires_at
            if exp and exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp and exp < now:
                continue
            pending_invites.append({
                "id": str(inv.id),
                "organization_id": str(org.id),
                "organization_name": org.name,
                "store_id": str(inv.store_id) if inv.store_id else None,
                "role": inv.role,
                "all_stores_access": bool(inv.all_stores_access),
                "expires_at": inv.expires_at.isoformat() if inv.expires_at else None,
            })

    return {
        "user": {
            "id": str(user.id),
            "email": profile.email if profile else user.email,
            "full_name": profile.full_name if profile else user.full_name,
            "phone": profile.phone if profile else user.phone,
            "default_organization_id": (
                str(profile.default_organization_id)
                if profile and profile.default_organization_id
                else None
            ),
            "default_store_id": (
                str(profile.default_store_id)
                if profile and profile.default_store_id
                else None
            ),
        },
        "organizations": org_list,
        "pending_invitations": pending_invites,
        "needs_onboarding": len(org_list) == 0,
    }


def _load_me_payload(user) -> dict:
    email_local = user.email.split("@")[0] if user.email else ""
    with read_session() as rdb:
        profile = rdb.get(Profile, user.id)
        if profile is not None and not profile.is_active:
            return {
                "_err_status": 403,
                "code": "ACCOUNT_INACTIVE",
                "message": "Account is deactivated",
            }
        needs_write = (profile is None and bool(user.email)) or (
            profile is not None
            and (
                (not profile.phone and bool(user.phone))
                or (
                    (not profile.full_name or profile.full_name == email_local)
                    and bool(user.full_name)
                )
            )
        )
        if not needs_write:
            return {"status": "success", "data": _build_me_payload(user, profile, session=rdb)}

    profile = db.session.get(Profile, user.id)
    if profile is None and user.email:
        profile = ensure_profile_for_user(user)
        db.session.commit()
    elif profile is not None:
        dirty = False
        if not profile.phone and user.phone:
            profile.phone = user.phone
            dirty = True
        if (not profile.full_name or profile.full_name == email_local) and user.full_name:
            profile.full_name = user.full_name
            dirty = True
        if dirty:
            db.session.commit()
    return {"status": "success", "data": _build_me_payload(user, profile)}


@auth_bp.route("/auth/me", methods=["GET"])
@require_auth
def get_me():
    user = g.current_user
    cache_key = f"auth_me:user:{user.id}"
    app_obj = current_app._get_current_object()

    try:
        payload = read_cache.fetch_strict(
            cache_key,
            lambda: _load_me_payload(user),
            ttl_seconds=30.0,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to load user workspace",
        }), 500

    if isinstance(payload, dict) and "_err_status" in payload:
        read_cache.invalidate_substring(cache_key)
        return jsonify({
            "status": "error",
            "code": payload["code"],
            "message": payload["message"],
        }), int(payload["_err_status"])

    orgs = payload.get("data", {}).get("organizations") or []
    if orgs:
        user_info = payload["data"].get("user") or {}
        default_org_id = user_info.get("default_organization_id") or orgs[0].get("id")
        target_org = next((o for o in orgs if o.get("id") == default_org_id), orgs[0])
        target_stores = target_org.get("stores") or []
        default_store_id = user_info.get("default_store_id")
        if not any(s.get("id") == default_store_id for s in target_stores):
            default_store_id = target_stores[0].get("id") if target_stores else None
        try:
            schedule_workspace_warmup(
                app_obj,
                uuid.UUID(str(target_org["id"])),
                uuid.UUID(str(default_store_id)) if default_store_id else None,
            )
        except (ValueError, TypeError, KeyError):
            pass

    return jsonify(payload), 200


@auth_bp.route("/auth/profile", methods=["PUT"])
@require_auth
def update_profile():
    user = g.current_user
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "code": "INVALID_BODY",
            "message": "JSON request body is required",
        }), 400

    try:
        profile = ensure_profile_for_user(user)
    except ValueError as exc:
        return jsonify({"status": "error", "code": "INVALID_USER", "message": str(exc)}), 400

    if "full_name" in data:
        full_name, err = validate_person_name(data.get("full_name"), "full_name")
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        profile.full_name = full_name

    if "phone" in data:
        phone, err = validate_and_normalize_phone(data.get("phone"), "phone", required=False)
        if err:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": err,
            }), 400
        profile.phone = phone

    if "default_organization_id" in data:
        raw_org = data.get("default_organization_id")
        if raw_org is None or str(raw_org).strip() == "":
            profile.default_organization_id = None
            profile.default_store_id = None
        else:
            org_uuid, err = parse_uuid_value(raw_org, "default_organization_id")
            if err:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
            member = (
                db.session.query(OrganizationMember)
                .filter(
                    OrganizationMember.organization_id == org_uuid,
                    OrganizationMember.user_id == user.id,
                    OrganizationMember.status == "active",
                )
                .first()
            )
            if member is None:
                return jsonify({
                    "status": "error",
                    "code": "FORBIDDEN",
                    "message": "You do not belong to that organization",
                }), 403
            profile.default_organization_id = org_uuid

    if "default_store_id" in data:
        raw_store = data.get("default_store_id")
        if raw_store is None or str(raw_store).strip() == "":
            profile.default_store_id = None
        else:
            store_uuid, err = parse_uuid_value(raw_store, "default_store_id")
            if err:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
            store = db.session.get(Store, store_uuid)
            if store is None or not store.is_active:
                return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Store not found"}), 404
            member = (
                db.session.query(OrganizationMember)
                .filter(
                    OrganizationMember.organization_id == store.organization_id,
                    OrganizationMember.user_id == user.id,
                    OrganizationMember.status == "active",
                )
                .first()
            )
            if member is None:
                return jsonify({
                    "status": "error",
                    "code": "FORBIDDEN",
                    "message": "You do not have access to that store",
                }), 403
            if not member.all_stores_access:
                sm = (
                    db.session.query(StoreMembership)
                    .filter(
                        StoreMembership.store_id == store.id,
                        StoreMembership.user_id == user.id,
                        StoreMembership.is_active.is_(True),
                    )
                    .first()
                )
                if sm is None:
                    return jsonify({
                        "status": "error",
                        "code": "FORBIDDEN",
                        "message": "You do not have access to that store",
                    }), 403
            profile.default_store_id = store.id
            if profile.default_organization_id != store.organization_id:
                profile.default_organization_id = store.organization_id

    profile.updated_at = datetime.now(timezone.utc)
    try:
        db.session.commit()
        invalidate_user_cache(user.id)
        if profile.default_organization_id:
            invalidate_authz_cache(profile.default_organization_id)
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to update profile",
        }), 500

    return jsonify({"status": "success", "data": _build_me_payload(user, profile)}), 200


@auth_bp.route("/onboarding/register", methods=["POST"])
@require_auth
def register_workspace():
    """Complete single-pharmacy or multi-store organization registration."""
    limited = apply_rate_limit("onboarding", 15, 60, current_app)
    if limited is not None:
        return limited

    user = g.current_user
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "code": "INVALID_BODY",
            "message": "JSON request body is required",
        }), 400

    reg_mode = str(data.get("registration_mode") or "single_pharmacy").strip()
    if reg_mode not in VALID_REG_MODES:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "registration_mode must be 'single_pharmacy' or 'multi_store'",
        }), 400

    owner_name, err = validate_person_name(
        data.get("owner_name") or user.full_name, "owner_name"
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    phone, err = validate_and_normalize_phone(data.get("phone"), "phone", required=True)
    if err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": err,
        }), 400

    contact_email, err = normalize_email(
        data.get("contact_email") or data.get("organization_email") or user.email,
        "contact_email",
        required=False,
    )
    if err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": err,
        }), 400

    store_payload = data.get("store") if isinstance(data.get("store"), dict) else data
    raw_store_email = (
        store_payload.get("store_email")
        or store_payload.get("email")
        or data.get("store_email")
    )
    branch_email, err = normalize_email(raw_store_email, "store_email", required=False)
    if err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": err,
        }), 400

    store_name, err = validate_business_name(
        store_payload.get("store_name") or data.get("store_name") or data.get("pharmacy_name"),
        "store_name",
        required=True,
        min_len=2,
        max_len=50,
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    if reg_mode == "single_pharmacy":
        org_name, org_err = validate_business_name(
            data.get("organization_name") or store_name,
            "organization_name",
            required=True,
            min_len=2,
            max_len=50,
        )
        if org_err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": org_err}), 400
        org_type = str(data.get("org_type") or "pharmacy").strip()
        single_shop_email = branch_email or contact_email
        conflict = find_email_conflict(single_shop_email, check_org=True, check_store=True)
        if conflict is not None:
            code, msg = conflict
            return jsonify({"status": "error", "code": code, "message": msg}), 409
        resolved_org_email = single_shop_email
        resolved_store_email = single_shop_email
    else:
        org_name, err = validate_business_name(
            data.get("organization_name"), "organization_name", required=True, min_len=2, max_len=150
        )
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        org_type = str(data.get("org_type") or "pharmacy_chain").strip()
        org_conflict = find_email_conflict(contact_email, check_org=True, check_store=False)
        if org_conflict is not None:
            code, msg = org_conflict
            return jsonify({"status": "error", "code": code, "message": msg}), 409
        if branch_email:
            store_conflict = find_email_conflict(branch_email, check_org=False, check_store=True)
            if store_conflict is not None:
                code, msg = store_conflict
                return jsonify({"status": "error", "code": code, "message": msg}), 409
        resolved_org_email = contact_email
        resolved_store_email = branch_email

    if org_type not in VALID_ORG_TYPES:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid organization type",
        }), 400

    default_store_type = "hospital_pharmacy" if org_type == "hospital" else (
        "clinic_dispensary" if org_type == "clinic" else "retail_pharmacy"
    )
    store_type = str(store_payload.get("store_type") or default_store_type).strip()
    if store_type not in VALID_STORE_TYPES:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid store_type",
        }), 400

    address_line1, err = validate_street_address(
        store_payload.get("address_line1") or store_payload.get("address") or data.get("address"),
        "address",
        required=True,
        max_len=70,
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    address_line2, err = validate_street_address(
        store_payload.get("address_line2") or data.get("address_line2"),
        "address_line2",
        required=False,
        max_len=70,
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    raw_state, err = clean_str(
        store_payload.get("state") or data.get("state"), "state", required=True, min_len=2, max_len=100
    )
    if err or not validate_place_name(raw_state):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid state name"}), 400
    state, state_err = validate_indian_state(raw_state)
    if state_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": state_err}), 400

    raw_city, err = clean_str(
        store_payload.get("city") or data.get("city"), "city", required=True, min_len=2, max_len=100
    )
    if err or not validate_place_name(raw_city):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid city name"}), 400
    city, city_err = validate_indian_city(raw_city, state=state)
    if city_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_err}), 400

    pin_code, err = clean_str(
        store_payload.get("pin_code") or data.get("pin_code"), "pin_code", required=True, min_len=6, max_len=6
    )
    pin_err = validate_pin_code_details(pin_code, state=state) if not err else err
    if err or pin_err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": pin_err,
        }), 400

    raw_gstin, err = clean_str(
        store_payload.get("gstin") or data.get("gstin"), "gstin", required=False, max_len=20
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
    gstin = raw_gstin.upper() if raw_gstin else None
    if gstin and not validate_gstin_format(gstin):
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "GSTIN must be a valid 15-character alphanumeric identifier",
        }), 400

    license_number, err = validate_license_number(
        store_payload.get("license_number") or data.get("license_number"),
        "license_number",
        required=False,
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    store_code, err = validate_store_code(
        store_payload.get("store_code") or "MAIN-01",
        "store_code",
        required=False,
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    try:
        profile = ensure_profile_for_user(user, full_name=owner_name, phone=phone)
        profile.full_name = owner_name
        profile.phone = phone

        org = Organization(
            name=org_name,
            org_type=org_type,
            registration_mode=reg_mode,
            phone=phone,
            email=resolved_org_email,
            address_line1=address_line1,
            address_line2=address_line2,
            city=city,
            state=state,
            pin_code=pin_code,
            gstin=gstin,
            license_number=license_number,
            is_active=True,
            created_by=profile.id,
        )
        db.session.add(org)
        db.session.flush()

        store = Store(
            organization_id=org.id,
            name=store_name,
            store_code=store_code,
            store_type=store_type,
            phone=phone,
            email=resolved_store_email,
            address_line1=address_line1,
            address_line2=address_line2,
            city=city,
            state=state,
            pin_code=pin_code,
            gstin=gstin,
            license_number=license_number,
            is_primary=True,
            is_active=True,
        )
        db.session.add(store)
        db.session.flush()

        org_member = OrganizationMember(
            organization_id=org.id,
            user_id=profile.id,
            role="owner",
            all_stores_access=True,
            status="active",
            invited_by=profile.id,
        )
        db.session.add(org_member)

        store_membership = StoreMembership(
            organization_id=org.id,
            store_id=store.id,
            user_id=profile.id,
            is_active=True,
        )
        db.session.add(store_membership)

        profile.default_organization_id = org.id
        profile.default_store_id = store.id

        record_audit_log(
            action="auth.register_workspace",
            resource_type="organization",
            resource_id=org.id,
            organization_id=org.id,
            store_id=store.id,
            actor_user_id=profile.id,
            details={"registration_mode": reg_mode, "org_type": org_type},
        )

        db.session.commit()
        invalidate_user_cache(profile.id)
        invalidate_org_cache(org.id)
        invalidate_authz_cache(org.id)
        schedule_workspace_warmup(current_app._get_current_object(), org.id, store.id, force=True)
    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": "Workspace registration conflicted with existing records",
        }), 409
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to register organization and store",
        }), 500

    return jsonify({
        "status": "success",
        "data": _build_me_payload(user, profile),
    }), 201
