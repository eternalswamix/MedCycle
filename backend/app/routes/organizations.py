"""Organization, Store, Roles, and Audit Log API routes."""

from __future__ import annotations

from datetime import datetime, timezone
import uuid
from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db, read_session
from app.models import (
    AuditLog,
    Organization,
    OrganizationMember,
    Profile,
    Store,
    StoreMembership,
)
from app.routes.auth import (
    VALID_ORG_TYPES,
    VALID_REG_MODES,
    VALID_STORE_TYPES,
    _serialize_org_membership,
    _serialize_store,
)
from app.services.auth import ensure_profile_for_user, require_auth
from app.services.cache import (
    invalidate_authz_cache,
    invalidate_org_cache,
    invalidate_user_cache,
    read_cache,
)
from app.services.warmer import schedule_workspace_warmup
from app.services.org_context import (
    get_authorized_context,
    get_authorized_stores_for_member,
)
from app.services.rbac import (
    ROLE_DEFINITIONS,
    ROLE_PERMISSIONS,
    has_permission,
    record_audit_log,
)
from app.services.security import (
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
    validate_phone_details,
    validate_phone_format,
    validate_pin_code_details,
    validate_pin_code_format,
    validate_place_name,
    validate_store_code,
    validate_street_address,
)

orgs_bp = Blueprint("organizations", __name__)


def fetch_user_organizations_payload(user_id: uuid.UUID) -> dict:
    with read_session() as rdb:
        rows = (
            rdb.query(OrganizationMember, Organization)
            .join(Organization, OrganizationMember.organization_id == Organization.id)
            .filter(
                OrganizationMember.user_id == user_id,
                OrganizationMember.status == "active",
                Organization.is_active.is_(True),
            )
            .order_by(Organization.name.asc())
            .all()
        )
        stores_by_org: dict[uuid.UUID, list[Store]] = {}
        if rows:
            org_ids = [org.id for _, org in rows]
            all_stores = (
                rdb.query(Store)
                .filter(Store.organization_id.in_(org_ids), Store.is_active.is_(True))
                .order_by(Store.is_primary.desc(), Store.name.asc())
                .all()
            )
            all_access_by_org = {m.organization_id: bool(m.all_stores_access) for m, _ in rows}
            need_store_membership = not all(all_access_by_org.values())
            member_store_ids = (
                {
                    sm.store_id
                    for sm in rdb.query(StoreMembership.store_id)
                    .filter(
                        StoreMembership.organization_id.in_(org_ids),
                        StoreMembership.user_id == user_id,
                        StoreMembership.is_active.is_(True),
                    )
                    .all()
                }
                if need_store_membership
                else set()
            )
            for s in all_stores:
                if all_access_by_org.get(s.organization_id) or s.id in member_store_ids:
                    stores_by_org.setdefault(s.organization_id, []).append(s)

    data = [
        _serialize_org_membership(org, member, stores_by_org.get(org.id, []))
        for member, org in rows
    ]
    return {"status": "success", "count": len(data), "data": data}


@orgs_bp.route("/organizations", methods=["GET"])
@require_auth
def list_organizations():
    user = g.current_user
    cache_key = f"orgs_list:user:{user.id}"
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_user_organizations_payload(user.id),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@orgs_bp.route("/organizations", methods=["POST"])
@require_auth
def create_organization():
    user = g.current_user
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    name, err = validate_business_name(data.get("name"), "name", required=True, min_len=2, max_len=150)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    org_type = str(data.get("org_type") or "pharmacy").strip()
    if org_type not in VALID_ORG_TYPES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid organization type"}), 400

    reg_mode = str(data.get("registration_mode") or "multi_store").strip()
    if reg_mode not in VALID_REG_MODES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid registration_mode"}), 400

    phone, err = validate_and_normalize_phone(data.get("phone"), "phone", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    email, err = normalize_email(data.get("email"), "email", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    store_email, err = normalize_email(data.get("store_email"), "store_email", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    raw_state, err = clean_str(data.get("state"), "state", required=True, min_len=2, max_len=100)
    if err or not validate_place_name(raw_state):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid state name"}), 400
    state, state_err = validate_indian_state(raw_state)
    if state_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": state_err}), 400

    raw_city, err = clean_str(data.get("city"), "city", required=True, min_len=2, max_len=100)
    if err or not validate_place_name(raw_city):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid city name"}), 400
    city, city_err = validate_indian_city(raw_city, state=state)
    if city_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_err}), 400

    pin_code, err = clean_str(data.get("pin_code"), "pin_code", required=True, min_len=6, max_len=6)
    pin_err = validate_pin_code_details(pin_code, state=state) if not err else err
    if err or pin_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": pin_err}), 400

    address_line1, err = validate_street_address(
        data.get("address_line1") or data.get("address"), "address_line1", required=True, max_len=70
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    raw_gstin, err = clean_str(data.get("gstin"), "gstin", required=False, max_len=20)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
    gstin = raw_gstin.upper() if raw_gstin else None
    if gstin and not validate_gstin_format(gstin):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid 15-character GSTIN"}), 400

    license_number, err = validate_license_number(data.get("license_number"), "license_number", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    store_name, err = validate_business_name(
        data.get("store_name") or f"{name} - Main Branch", "store_name", required=True, min_len=2, max_len=50
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    try:
        profile = ensure_profile_for_user(user)
        resolved_org_email = email
        if resolved_org_email is None and reg_mode == "single_pharmacy" and store_email is not None:
            resolved_org_email = store_email
        elif resolved_org_email is None and profile.email:
            fallback_email = profile.email.strip().lower()
            if find_email_conflict(fallback_email, check_org=True, check_store=False) is not None:
                return jsonify({
                    "status": "error",
                    "code": "EMAIL_REQUIRED",
                    "message": "Your account email is already used by another workspace. Please enter a unique organization email.",
                }), 400
            resolved_org_email = fallback_email

        org_conflict = find_email_conflict(resolved_org_email, check_org=True, check_store=False)
        if org_conflict is not None:
            code, msg = org_conflict
            return jsonify({"status": "error", "code": code, "message": msg}), 409

        if reg_mode == "single_pharmacy":
            resolved_store_email = store_email or resolved_org_email
            store_conflict = find_email_conflict(
                resolved_store_email,
                check_org=bool(resolved_store_email and resolved_store_email != resolved_org_email),
                check_store=True,
            )
            if store_conflict is not None:
                code, msg = store_conflict
                return jsonify({"status": "error", "code": code, "message": msg}), 409
        else:
            resolved_store_email = store_email
            if resolved_store_email:
                store_conflict = find_email_conflict(resolved_store_email, check_org=False, check_store=True)
                if store_conflict is not None:
                    code, msg = store_conflict
                    return jsonify({"status": "error", "code": code, "message": msg}), 409

        org = Organization(
            name=name,
            org_type=org_type,
            registration_mode=reg_mode,
            phone=phone,
            email=resolved_org_email,
            address_line1=address_line1,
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
            store_code="MAIN-01",
            store_type="hospital_pharmacy" if org_type == "hospital" else "retail_pharmacy",
            phone=phone,
            email=resolved_store_email,
            address_line1=address_line1,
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

        member = OrganizationMember(
            organization_id=org.id,
            user_id=profile.id,
            role="owner",
            all_stores_access=True,
            status="active",
            invited_by=profile.id,
        )
        db.session.add(member)
        db.session.add(
            StoreMembership(
                organization_id=org.id,
                store_id=store.id,
                user_id=profile.id,
                is_active=True,
            )
        )
        record_audit_log(
            action="org.created",
            resource_type="organization",
            resource_id=org.id,
            organization_id=org.id,
            store_id=store.id,
            actor_user_id=profile.id,
            details={"org_type": org_type},
        )
        db.session.commit()
        invalidate_user_cache(profile.id)
        invalidate_org_cache(org.id)
    except IntegrityError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "CONFLICT", "message": "Organization or store email already exists"}), 409
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to create organization"}), 500

    return jsonify({
        "status": "success",
        "data": _serialize_org_membership(org, member, [store]),
    }), 201


@orgs_bp.route("/organizations/<org_id>", methods=["PUT"])
@require_auth
def update_organization(org_id):
    user = g.current_user
    org_uuid, err = parse_uuid_value(org_id, "organization_id")
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    org = db.session.get(Organization, org_uuid)
    if org is None or not org.is_active:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Organization not found"}), 404

    member = (
        db.session.query(OrganizationMember)
        .filter(
            OrganizationMember.organization_id == org.id,
            OrganizationMember.user_id == user.id,
            OrganizationMember.status == "active",
        )
        .first()
    )
    if member is None or not has_permission(member.role, "org.manage"):
        return jsonify({"status": "error", "code": "FORBIDDEN", "message": "Only organization owners or admins can update organization settings"}), 403

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    if "name" in data:
        val, err = validate_business_name(data.get("name"), "name", required=True, min_len=2, max_len=150)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        org.name = val

    if "org_type" in data:
        val = str(data.get("org_type")).strip()
        if val not in VALID_ORG_TYPES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid organization type"}), 400
        org.org_type = val

    if "registration_mode" in data:
        candidate_mode = str(data.get("registration_mode") or "").strip()
        if candidate_mode not in VALID_REG_MODES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "registration_mode must be 'single_pharmacy' or 'multi_store'"}), 400
        if candidate_mode == "single_pharmacy" and org.registration_mode != "single_pharmacy":
            active_store_count = (
                db.session.query(Store)
                .filter(Store.organization_id == org.id, Store.is_active.is_(True))
                .count()
            )
            if active_store_count > 1:
                return jsonify({
                    "status": "error",
                    "code": "MULTI_STORE_HAS_BRANCHES",
                    "message": "Deactivate extra branches so only one active store remains before switching to Single Pharmacy mode",
                }), 409
        org.registration_mode = candidate_mode

    for str_field, max_len in (("phone", 25), ("email", 150), ("address_line1", 70), ("address_line2", 70), ("city", 100), ("state", 100), ("pin_code", 6), ("license_number", 80)):
        if str_field in data:
            if str_field == "email":
                val, err = normalize_email(data.get("email"), "email", required=False)
                if err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
                existing_org_email = org.email.strip().lower() if org.email else None
                if val != existing_org_email:
                    return jsonify({
                        "status": "error",
                        "code": "EMAIL_IMMUTABLE",
                        "message": "Organization email cannot be changed after creation.",
                    }), 400
                continue
            if str_field == "phone":
                val, phone_err = validate_and_normalize_phone(data.get("phone"), "phone", required=False)
                if phone_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": phone_err}), 400
                org.phone = val
                continue
            if str_field == "license_number":
                val, lic_err = validate_license_number(data.get("license_number"), "license_number", required=False)
                if lic_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": lic_err}), 400
                org.license_number = val
                continue
            if str_field in ("address_line1", "address_line2"):
                val, addr_err = validate_street_address(data.get(str_field), str_field, required=False, max_len=max_len)
                if addr_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": addr_err}), 400
                setattr(org, str_field, val)
                continue
            val, err = clean_str(data.get(str_field), str_field, required=False, max_len=max_len)
            if err:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
            if str_field == "city" and val:
                if not validate_place_name(val):
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Enter a valid city name"}), 400
                canonical_city, city_err = validate_indian_city(val)
                if city_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_err}), 400
                val = canonical_city
            if str_field == "state" and val:
                if not validate_place_name(val):
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Enter a valid state name"}), 400
                canonical_state, state_err = validate_indian_state(val)
                if state_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": state_err}), 400
                val = canonical_state
            if str_field == "pin_code" and val:
                pin_err = validate_pin_code_details(val)
                if pin_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": pin_err}), 400
            setattr(org, str_field, val)

    if ("city" in data or "state" in data) and org.city and org.state:
        _, city_state_err = validate_indian_city(org.city, state=org.state)
        if city_state_err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_state_err}), 400
    if ("state" in data or "pin_code" in data) and org.state and org.pin_code:
        cross_err = validate_pin_code_details(org.pin_code, state=org.state)
        if cross_err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": cross_err}), 400

    if "gstin" in data:
        raw_gstin, err = clean_str(data.get("gstin"), "gstin", required=False, max_len=20)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        gstin = raw_gstin.upper() if raw_gstin else None
        if gstin and not validate_gstin_format(gstin):
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid 15-character GSTIN"}), 400
        org.gstin = gstin

    org.updated_at = datetime.now(timezone.utc)
    try:
        record_audit_log(
            action="org.updated",
            resource_type="organization",
            resource_id=org.id,
            organization_id=org.id,
            actor_user_id=user.id,
            details={"updated_fields": sorted(list(data.keys()))},
        )
        db.session.commit()
        invalidate_org_cache(org.id)
        invalidate_authz_cache(org.id)
        invalidate_user_cache(user.id)
        read_cache.invalidate_substring("orgs_list:")
        read_cache.invalidate_substring("auth_me:")
        schedule_workspace_warmup(current_app._get_current_object(), org.id, None, force=True)
    except IntegrityError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "CONFLICT", "message": "Organization email already exists"}), 409
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to update organization"}), 500

    stores = get_authorized_stores_for_member(org.id, member)
    return jsonify({"status": "success", "data": _serialize_org_membership(org, member, stores)}), 200


def stores_cache_key(
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    all_stores_access: bool,
    include_inactive: bool,
) -> str:
    scope = "all_access" if all_stores_access else f"user:{user_id}"
    return f"stores:org:{org_id}:{scope}:inact:{include_inactive}"


def fetch_stores_payload(
    org_id: uuid.UUID,
    member: OrganizationMember,
    include_inactive: bool = False,
) -> dict:
    with read_session() as rdb:
        stores = get_authorized_stores_for_member(
            org_id, member, include_inactive=include_inactive, session=rdb
        )
    data = [_serialize_store(s) for s in stores]
    return {"status": "success", "count": len(data), "data": data}


@orgs_bp.route("/stores", methods=["GET"])
def list_stores():
    ctx, err_resp = get_authorized_context(required_permission="store.view")
    if err_resp is not None or ctx is None:
        return err_resp

    include_inactive = (
        request.args.get("include_inactive", "").strip().lower() == "true"
        and has_permission(ctx.effective_role, "store.manage")
    )
    org_id = ctx.organization.id
    member = ctx.membership
    cache_key = stores_cache_key(
        org_id, ctx.user.id, bool(member.all_stores_access), include_inactive
    )
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_stores_payload(org_id, member, include_inactive=include_inactive),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@orgs_bp.route("/stores", methods=["POST"])
def create_store():
    ctx, err_resp = get_authorized_context(required_permission="store.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    name, err = validate_business_name(data.get("name"), "name", required=True, min_len=2, max_len=50)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    store_type = str(data.get("store_type") or "retail_pharmacy").strip()
    if store_type not in VALID_STORE_TYPES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid store_type"}), 400

    store_code, err = validate_store_code(data.get("store_code"), "store_code", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    phone, err = validate_and_normalize_phone(data.get("phone"), "phone", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    existing_count = db.session.query(Store).filter(Store.organization_id == ctx.organization.id).count()
    if ctx.organization.registration_mode != "multi_store" and existing_count >= 1:
        return jsonify({
            "status": "error",
            "code": "SINGLE_PHARMACY_LIMIT",
            "message": "Single pharmacy workspaces are limited to one shop. Upgrade your organization to Multi-Store mode in Organization Settings before adding branches.",
        }), 403

    email, err = normalize_email(data.get("email"), "email", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
    if email:
        email_conflict = find_email_conflict(email, check_org=False, check_store=True)
        if email_conflict is not None:
            code, msg = email_conflict
            return jsonify({"status": "error", "code": code, "message": msg}), 409

    address_line1, err = validate_street_address(
        data.get("address_line1") or data.get("address"), "address_line1", required=True, max_len=70
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    address_line2, err = validate_street_address(data.get("address_line2"), "address_line2", required=False, max_len=70)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    raw_state, err = clean_str(data.get("state"), "state", required=True, min_len=2, max_len=100)
    if err or not validate_place_name(raw_state):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid state name"}), 400
    state, state_err = validate_indian_state(raw_state)
    if state_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": state_err}), 400

    raw_city, err = clean_str(data.get("city"), "city", required=True, min_len=2, max_len=100)
    if err or not validate_place_name(raw_city):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Enter a valid city name"}), 400
    city, city_err = validate_indian_city(raw_city, state=state)
    if city_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_err}), 400

    pin_code, err = clean_str(data.get("pin_code"), "pin_code", required=True, min_len=6, max_len=6)
    pin_err = validate_pin_code_details(pin_code, state=state) if not err else err
    if err or pin_err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": pin_err}), 400

    raw_gstin, err = clean_str(data.get("gstin"), "gstin", required=False, max_len=20)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
    gstin = raw_gstin.upper() if raw_gstin else None
    if gstin and not validate_gstin_format(gstin):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid 15-character GSTIN"}), 400

    license_number, err = validate_license_number(data.get("license_number"), "license_number", required=False)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    try:
        store = Store(
            organization_id=ctx.organization.id,
            name=name,
            store_code=store_code,
            store_type=store_type,
            phone=phone,
            email=email,
            address_line1=address_line1,
            address_line2=address_line2,
            city=city,
            state=state,
            pin_code=pin_code,
            gstin=gstin,
            license_number=license_number,
            is_primary=(existing_count == 0),
            is_active=True,
        )
        db.session.add(store)
        db.session.flush()

        record_audit_log(
            action="store.created",
            resource_type="store",
            resource_id=store.id,
            organization_id=ctx.organization.id,
            store_id=store.id,
            actor_user_id=ctx.user.id,
            details={"store_name": store.name, "store_type": store.store_type},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        invalidate_authz_cache(ctx.organization.id)
        invalidate_user_cache(ctx.user.id)
        read_cache.invalidate_substring("orgs_list:")
        read_cache.invalidate_substring("auth_me:")
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": "A store with this name or code already exists in your organization",
        }), 409
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to create store"}), 500

    return jsonify({"status": "success", "data": _serialize_store(store)}), 201


@orgs_bp.route("/stores/<store_id>", methods=["PUT"])
def update_store(store_id):
    ctx, err_resp = get_authorized_context(required_permission="store.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    store_uuid, err = parse_uuid_value(store_id, "store_id")
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    store = (
        db.session.query(Store)
        .filter(Store.id == store_uuid, Store.organization_id == ctx.organization.id)
        .first()
    )
    if store is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Store not found for this organization"}), 404

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    if "name" in data:
        val, err = validate_business_name(data.get("name"), "name", required=True, min_len=2, max_len=50)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        store.name = val

    if "store_type" in data:
        val = str(data.get("store_type")).strip()
        if val not in VALID_STORE_TYPES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid store_type"}), 400
        store.store_type = val

    for field, max_len in (("store_code", 40), ("phone", 25), ("email", 150), ("address_line1", 70), ("address_line2", 70), ("city", 100), ("state", 100), ("pin_code", 6), ("license_number", 80)):
        if field in data:
            if field == "email":
                val, err = normalize_email(data.get("email"), "email", required=False)
                if err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
                existing_store_email = store.email.strip().lower() if store.email else None
                if val != existing_store_email:
                    return jsonify({
                        "status": "error",
                        "code": "EMAIL_IMMUTABLE",
                        "message": "Store email cannot be changed after creation.",
                    }), 400
                continue
            if field == "store_code":
                val, code_err = validate_store_code(data.get("store_code"), "store_code", required=False)
                if code_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": code_err}), 400
                store.store_code = val
                continue
            if field == "phone":
                val, phone_err = validate_and_normalize_phone(data.get("phone"), "phone", required=False)
                if phone_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": phone_err}), 400
                store.phone = val
                continue
            if field == "license_number":
                val, lic_err = validate_license_number(data.get("license_number"), "license_number", required=False)
                if lic_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": lic_err}), 400
                store.license_number = val
                continue
            if field in ("address_line1", "address_line2"):
                val, addr_err = validate_street_address(
                    data.get(field), field, required=(field == "address_line1"), max_len=max_len
                )
                if addr_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": addr_err}), 400
                setattr(store, field, val if val is not None else ("" if field == "address_line1" else None))
                continue
            val, err = clean_str(data.get(field), field, required=False, max_len=max_len)
            if err:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
            if field == "city" and val:
                if not validate_place_name(val):
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Enter a valid city name"}), 400
                canonical_city, city_err = validate_indian_city(val)
                if city_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_err}), 400
                val = canonical_city
            if field == "state" and val:
                if not validate_place_name(val):
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Enter a valid state name"}), 400
                canonical_state, state_err = validate_indian_state(val)
                if state_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": state_err}), 400
                val = canonical_state
            if field == "pin_code" and val:
                pin_err = validate_pin_code_details(val)
                if pin_err:
                    return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": pin_err}), 400
            setattr(store, field, val if val is not None else ("" if field in ("address_line1", "city", "state", "pin_code") else None))

    if ("city" in data or "state" in data) and store.city and store.state:
        _, city_state_err = validate_indian_city(store.city, state=store.state)
        if city_state_err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": city_state_err}), 400
    if ("state" in data or "pin_code" in data) and store.state and store.pin_code:
        cross_err = validate_pin_code_details(store.pin_code, state=store.state)
        if cross_err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": cross_err}), 400

    if "gstin" in data:
        raw_gstin, err = clean_str(data.get("gstin"), "gstin", required=False, max_len=20)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        gstin = raw_gstin.upper() if raw_gstin else None
        if gstin and not validate_gstin_format(gstin):
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid 15-character GSTIN"}), 400
        store.gstin = gstin

    if "is_active" in data:
        desired_active = bool(data.get("is_active"))
        if not desired_active and store.is_active:
            other_active = (
                db.session.query(Store)
                .filter(
                    Store.organization_id == ctx.organization.id,
                    Store.id != store.id,
                    Store.is_active.is_(True),
                )
                .count()
            )
            if other_active == 0:
                return jsonify({
                    "status": "error",
                    "code": "LAST_ACTIVE_STORE",
                    "message": "Cannot deactivate the last active store in an organization",
                }), 400
        store.is_active = desired_active

    if data.get("is_primary") is True:
        if not store.is_active:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "An inactive store cannot be primary"}), 400
        db.session.query(Store).filter(Store.organization_id == ctx.organization.id).update({"is_primary": False})
        store.is_primary = True

    store.updated_at = datetime.now(timezone.utc)
    try:
        record_audit_log(
            action="store.updated",
            resource_type="store",
            resource_id=store.id,
            organization_id=ctx.organization.id,
            store_id=store.id,
            actor_user_id=ctx.user.id,
            details={"is_active": store.is_active, "is_primary": store.is_primary},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        invalidate_authz_cache(ctx.organization.id)
        invalidate_user_cache(ctx.user.id)
        read_cache.invalidate_substring("orgs_list:")
        read_cache.invalidate_substring("auth_me:")
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except IntegrityError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "CONFLICT", "message": "Store name or code already exists"}), 409
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to update store"}), 500

    return jsonify({"status": "success", "data": _serialize_store(store)}), 200


@orgs_bp.route("/roles", methods=["GET"])
@require_auth
def list_roles():
    roles = []
    for role_key, meta in ROLE_DEFINITIONS.items():
        roles.append({
            **meta,
            "permissions": sorted(ROLE_PERMISSIONS.get(role_key, frozenset())),
        })
    roles.sort(key=lambda item: item["hierarchy_rank"], reverse=True)
    return jsonify({"status": "success", "data": roles}), 200


def fetch_audit_logs_payload(org_id: uuid.UUID, limit: int) -> dict:
    with read_session() as rdb:
        rows = (
            rdb.query(AuditLog, Profile)
            .outerjoin(Profile, AuditLog.actor_user_id == Profile.id)
            .filter(AuditLog.organization_id == org_id)
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
            .all()
        )
    data = [
        {
            "id": str(log.id),
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "store_id": str(log.store_id) if log.store_id else None,
            "actor_user_id": str(log.actor_user_id) if log.actor_user_id else None,
            "actor_name": actor.full_name if actor else "System",
            "actor_email": actor.email if actor else None,
            "details": log.details,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        }
        for log, actor in rows
    ]
    return {"status": "success", "count": len(data), "data": data}


@orgs_bp.route("/audit-logs", methods=["GET"])
def list_audit_logs():
    ctx, err_resp = get_authorized_context(required_permission="audit.view")
    if err_resp is not None or ctx is None:
        return err_resp

    limit_raw = request.args.get("limit", "50")
    try:
        limit = max(1, min(200, int(limit_raw)))
    except ValueError:
        limit = 50

    org_id = ctx.organization.id
    cache_key = f"audit:org:{org_id}:limit:{limit}"
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_audit_logs_payload(org_id, limit),
        fresh_ttl=20.0,
        stale_ttl=300.0,
        app=app_obj,
    )
    return jsonify(payload), 200
