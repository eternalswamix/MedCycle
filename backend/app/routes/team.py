"""Team members, role assignment, and invitation API routes."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import uuid

from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db, read_session
from app.models import (
    Invitation,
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
from app.services.warmer import schedule_workspace_warmup
from app.services.org_context import get_authorized_context
from app.services.rbac import (
    VALID_ROLES,
    can_assign_role,
    can_modify_member,
    record_audit_log,
)
from app.services.security import (
    apply_rate_limit,
    clean_str,
    parse_uuid_value,
    validate_email_format,
)

team_bp = Blueprint("team", __name__)

VALID_MEMBER_STATUSES = frozenset({"active", "inactive", "suspended"})
INVITATION_TTL_DAYS = 7


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _serialize_member(
    member: OrganizationMember, profile: Profile, store_ids: list[str]
) -> dict:
    return {
        "id": str(member.id),
        "organization_id": str(member.organization_id),
        "user_id": str(member.user_id),
        "full_name": profile.full_name,
        "email": profile.email,
        "phone": profile.phone,
        "role": member.role,
        "all_stores_access": bool(member.all_stores_access),
        "store_ids": store_ids,
        "status": member.status,
        "joined_at": member.joined_at.isoformat() if member.joined_at else None,
    }


def fetch_team_members_payload(org_id: uuid.UUID) -> dict:
    with read_session() as rdb:
        rows = (
            rdb.query(OrganizationMember, Profile)
            .join(Profile, OrganizationMember.user_id == Profile.id)
            .filter(OrganizationMember.organization_id == org_id)
            .order_by(OrganizationMember.created_at.asc())
            .all()
        )

        store_rows = (
            rdb.query(StoreMembership)
            .filter(
                StoreMembership.organization_id == org_id,
                StoreMembership.is_active.is_(True),
            )
            .all()
        )
    stores_by_user: dict[uuid.UUID, list[str]] = {}
    for sm in store_rows:
        stores_by_user.setdefault(sm.user_id, []).append(str(sm.store_id))

    data = [
        _serialize_member(member, profile, stores_by_user.get(member.user_id, []))
        for member, profile in rows
    ]
    return {"status": "success", "count": len(data), "data": data}


@team_bp.route("/team/members", methods=["GET"])
def list_team_members():
    ctx, err_resp = get_authorized_context(required_permission="team.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    cache_key = f"team_members:org:{org_id}"
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_team_members_payload(org_id),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@team_bp.route("/team/members/<member_id>", methods=["PUT"])
def update_team_member(member_id):
    ctx, err_resp = get_authorized_context(required_permission="team.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    member_uuid, err = parse_uuid_value(member_id, "member_id")
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    target = (
        db.session.query(OrganizationMember)
        .filter(
            OrganizationMember.id == member_uuid,
            OrganizationMember.organization_id == ctx.organization.id,
        )
        .first()
    )
    if target is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Team member not found"}), 404

    if not can_modify_member(ctx.effective_role, target.role):
        return jsonify({
            "status": "error",
            "code": "FORBIDDEN",
            "message": "You do not have permission to modify this member",
        }), 403

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    new_role = target.role
    if "role" in data:
        candidate_role = str(data.get("role") or "").strip()
        if candidate_role not in VALID_ROLES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid role"}), 400
        if not can_assign_role(ctx.effective_role, candidate_role):
            return jsonify({
                "status": "error",
                "code": "FORBIDDEN",
                "message": "You cannot assign the requested role",
            }), 403
        new_role = candidate_role

    new_status = target.status
    if "status" in data:
        candidate_status = str(data.get("status") or "").strip()
        if candidate_status not in VALID_MEMBER_STATUSES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid member status"}), 400
        new_status = candidate_status

    # Protect the last active owner in the organization.
    if target.role == "owner" and (new_role != "owner" or new_status != "active"):
        other_active_owners = (
            db.session.query(OrganizationMember)
            .filter(
                OrganizationMember.organization_id == ctx.organization.id,
                OrganizationMember.id != target.id,
                OrganizationMember.role == "owner",
                OrganizationMember.status == "active",
            )
            .count()
        )
        if other_active_owners == 0:
            return jsonify({
                "status": "error",
                "code": "LAST_OWNER_PROTECTED",
                "message": "Organization must retain at least one active owner",
            }), 400

    new_all_stores = (
        bool(data["all_stores_access"])
        if "all_stores_access" in data
        else target.all_stores_access
    )

    validated_store_ids: list[uuid.UUID] | None = None
    if "store_ids" in data:
        raw_ids = data.get("store_ids")
        if not isinstance(raw_ids, list):
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "store_ids must be an array"}), 400
        validated_store_ids = []
        for raw_sid in raw_ids:
            sid, sid_err = parse_uuid_value(raw_sid, "store_id")
            if sid_err or sid is None:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": sid_err or "Invalid store_id"}), 400
            store = (
                db.session.query(Store)
                .filter(Store.id == sid, Store.organization_id == ctx.organization.id)
                .first()
            )
            if store is None:
                return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Assigned store does not belong to this organization"}), 404
            if sid not in validated_store_ids:
                validated_store_ids.append(sid)

    try:
        target.role = new_role
        target.status = new_status
        target.all_stores_access = new_all_stores
        target.updated_at = datetime.now(timezone.utc)

        if validated_store_ids is not None:
            db.session.query(StoreMembership).filter(
                StoreMembership.organization_id == ctx.organization.id,
                StoreMembership.user_id == target.user_id,
            ).update({"is_active": False})

            for sid in validated_store_ids:
                existing_sm = (
                    db.session.query(StoreMembership)
                    .filter(
                        StoreMembership.store_id == sid,
                        StoreMembership.user_id == target.user_id,
                    )
                    .first()
                )
                if existing_sm:
                    existing_sm.is_active = True
                    existing_sm.updated_at = datetime.now(timezone.utc)
                else:
                    db.session.add(
                        StoreMembership(
                            organization_id=ctx.organization.id,
                            store_id=sid,
                            user_id=target.user_id,
                            is_active=True,
                        )
                    )

        record_audit_log(
            action="team.member_updated",
            resource_type="organization_member",
            resource_id=target.id,
            organization_id=ctx.organization.id,
            actor_user_id=ctx.user.id,
            details={"role": new_role, "status": new_status, "all_stores_access": new_all_stores},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        invalidate_authz_cache(ctx.organization.id)
        invalidate_user_cache(target.user_id)
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to update team member"}), 500

    profile = db.session.get(Profile, target.user_id)
    active_store_ids = [
        str(sm.store_id)
        for sm in db.session.query(StoreMembership).filter(
            StoreMembership.organization_id == ctx.organization.id,
            StoreMembership.user_id == target.user_id,
            StoreMembership.is_active.is_(True),
        ).all()
    ]
    return jsonify({
        "status": "success",
        "data": _serialize_member(target, profile, active_store_ids),
    }), 200


@team_bp.route("/team/members/<member_id>", methods=["DELETE"])
def remove_team_member(member_id):
    ctx, err_resp = get_authorized_context(required_permission="team.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    member_uuid, err = parse_uuid_value(member_id, "member_id")
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    target = (
        db.session.query(OrganizationMember)
        .filter(
            OrganizationMember.id == member_uuid,
            OrganizationMember.organization_id == ctx.organization.id,
        )
        .first()
    )
    if target is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Team member not found"}), 404

    if not can_modify_member(ctx.effective_role, target.role):
        return jsonify({"status": "error", "code": "FORBIDDEN", "message": "Cannot remove this member"}), 403

    if target.role == "owner":
        other_active_owners = (
            db.session.query(OrganizationMember)
            .filter(
                OrganizationMember.organization_id == ctx.organization.id,
                OrganizationMember.id != target.id,
                OrganizationMember.role == "owner",
                OrganizationMember.status == "active",
            )
            .count()
        )
        if other_active_owners == 0:
            return jsonify({
                "status": "error",
                "code": "LAST_OWNER_PROTECTED",
                "message": "Cannot remove the last active owner",
            }), 400

    try:
        target.status = "inactive"
        target.updated_at = datetime.now(timezone.utc)
        db.session.query(StoreMembership).filter(
            StoreMembership.organization_id == ctx.organization.id,
            StoreMembership.user_id == target.user_id,
        ).update({"is_active": False})
        record_audit_log(
            action="team.member_deactivated",
            resource_type="organization_member",
            resource_id=target.id,
            organization_id=ctx.organization.id,
            actor_user_id=ctx.user.id,
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        invalidate_authz_cache(ctx.organization.id)
        invalidate_user_cache(target.user_id)
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to deactivate member"}), 500

    return jsonify({"status": "success", "message": "Member deactivated"}), 200


def fetch_team_invitations_payload(org_id: uuid.UUID) -> dict:
    with read_session() as rdb:
        rows = (
            rdb.query(Invitation, Store)
            .outerjoin(Store, Invitation.store_id == Store.id)
            .filter(Invitation.organization_id == org_id)
            .order_by(Invitation.created_at.desc())
            .all()
        )
    data = [
        {
            "id": str(inv.id),
            "email": inv.email,
            "role": inv.role,
            "all_stores_access": bool(inv.all_stores_access),
            "store_id": str(inv.store_id) if inv.store_id else None,
            "store_name": store.name if store else None,
            "status": inv.status,
            "expires_at": inv.expires_at.isoformat() if inv.expires_at else None,
            "created_at": inv.created_at.isoformat() if inv.created_at else None,
        }
        for inv, store in rows
    ]
    return {"status": "success", "count": len(data), "data": data}


@team_bp.route("/team/invitations", methods=["GET"])
def list_invitations():
    ctx, err_resp = get_authorized_context(required_permission="team.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    cache_key = f"team_invitations:org:{org_id}"
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_team_invitations_payload(org_id),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@team_bp.route("/team/invitations", methods=["POST"])
def create_invitation():
    limited = apply_rate_limit("invite", 25, 60, current_app)
    if limited is not None:
        return limited

    ctx, err_resp = get_authorized_context(required_permission="team.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    email_raw, err = clean_str(data.get("email"), "email", required=True, max_len=150)
    if err or not email_raw or not validate_email_format(email_raw):
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Valid email is required"}), 400
    email = email_raw.lower()

    role = str(data.get("role") or "staff").strip()
    if role not in VALID_ROLES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid role"}), 400
    if not can_assign_role(ctx.effective_role, role):
        return jsonify({"status": "error", "code": "FORBIDDEN", "message": "You cannot invite a user with that role"}), 403

    all_stores_access = (
        True
        if ctx.organization.registration_mode == "single_pharmacy"
        else bool(data.get("all_stores_access", False))
    )
    store_uuid = None
    if ctx.organization.registration_mode == "single_pharmacy":
        single_store = (
            db.session.query(Store)
            .filter(Store.organization_id == ctx.organization.id, Store.is_active.is_(True))
            .order_by(Store.is_primary.desc(), Store.created_at.asc())
            .first()
        )
        store_uuid = single_store.id if single_store else (ctx.store.id if ctx.store else None)
    elif not all_stores_access:
        raw_store = data.get("store_id") or (str(ctx.store.id) if ctx.store else None)
        if raw_store:
            store_uuid, err = parse_uuid_value(raw_store, "store_id")
            if err:
                return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
            store = (
                db.session.query(Store)
                .filter(Store.id == store_uuid, Store.organization_id == ctx.organization.id)
                .first()
            )
            if store is None:
                return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Store not found in this organization"}), 404

    # Prevent duplicate active membership
    existing_profile = db.session.query(Profile).filter(db.func.lower(Profile.email) == email).first()
    if existing_profile:
        existing_member = (
            db.session.query(OrganizationMember)
            .filter(
                OrganizationMember.organization_id == ctx.organization.id,
                OrganizationMember.user_id == existing_profile.id,
                OrganizationMember.status == "active",
            )
            .first()
        )
        if existing_member:
            return jsonify({
                "status": "error",
                "code": "ALREADY_MEMBER",
                "message": "This user is already an active member of your organization",
            }), 409

    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(days=INVITATION_TTL_DAYS)

    try:
        # Revoke any older pending invitations for the same email in this org.
        db.session.query(Invitation).filter(
            Invitation.organization_id == ctx.organization.id,
            db.func.lower(Invitation.email) == email,
            Invitation.status == "pending",
        ).update({"status": "revoked"})

        invitation = Invitation(
            organization_id=ctx.organization.id,
            store_id=store_uuid,
            email=email,
            role=role,
            all_stores_access=all_stores_access,
            token_hash=token_hash,
            status="pending",
            invited_by=ctx.user.id,
            expires_at=expires_at,
        )
        db.session.add(invitation)
        db.session.flush()

        record_audit_log(
            action="team.invitation_created",
            resource_type="invitation",
            resource_id=invitation.id,
            organization_id=ctx.organization.id,
            store_id=store_uuid,
            actor_user_id=ctx.user.id,
            details={"role": role, "all_stores_access": all_stores_access},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        read_cache.invalidate_substring("auth_me:")
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except (IntegrityError, SQLAlchemyError):
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to create invitation"}), 500

    return jsonify({
        "status": "success",
        "data": {
            "id": str(invitation.id),
            "email": invitation.email,
            "role": invitation.role,
            "all_stores_access": bool(invitation.all_stores_access),
            "store_id": str(invitation.store_id) if invitation.store_id else None,
            "status": invitation.status,
            "expires_at": invitation.expires_at.isoformat(),
            "invite_token": raw_token,
        },
    }), 201


@team_bp.route("/team/invitations/<invitation_id>", methods=["DELETE"])
def revoke_invitation(invitation_id):
    ctx, err_resp = get_authorized_context(required_permission="team.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    inv_uuid, err = parse_uuid_value(invitation_id, "invitation_id")
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    invitation = (
        db.session.query(Invitation)
        .filter(
            Invitation.id == inv_uuid,
            Invitation.organization_id == ctx.organization.id,
        )
        .first()
    )
    if invitation is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Invitation not found"}), 404

    if invitation.status != "pending":
        return jsonify({"status": "error", "code": "INVALID_STATE", "message": "Only pending invitations can be revoked"}), 400

    try:
        invitation.status = "revoked"
        invitation.updated_at = datetime.now(timezone.utc)
        record_audit_log(
            action="team.invitation_revoked",
            resource_type="invitation",
            resource_id=invitation.id,
            organization_id=ctx.organization.id,
            actor_user_id=ctx.user.id,
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        read_cache.invalidate_substring("auth_me:")
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to revoke invitation"}), 500

    return jsonify({"status": "success", "message": "Invitation revoked"}), 200


@team_bp.route("/team/invitations/accept", methods=["POST"])
@require_auth
def accept_invitation():
    """Accept an invitation by token or invitation_id for the authenticated user's email."""
    user = g.current_user
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    raw_token = str(data.get("token") or "").strip()
    raw_inv_id = data.get("invitation_id")

    invitation = None
    if raw_token:
        invitation = (
            db.session.query(Invitation)
            .filter(Invitation.token_hash == _hash_token(raw_token))
            .first()
        )
    elif raw_inv_id:
        inv_uuid, err = parse_uuid_value(raw_inv_id, "invitation_id")
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        invitation = db.session.get(Invitation, inv_uuid)
    else:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invitation token or invitation_id is required"}), 400

    if invitation is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Invitation not found"}), 404

    if invitation.status != "pending":
        return jsonify({"status": "error", "code": "INVALID_STATE", "message": f"Invitation is {invitation.status}"}), 400

    now = datetime.now(timezone.utc)
    exp = invitation.expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp and exp < now:
        invitation.status = "expired"
        db.session.commit()
        return jsonify({"status": "error", "code": "EXPIRED", "message": "Invitation has expired"}), 400

    if not user.email or invitation.email.lower() != user.email.lower():
        return jsonify({
            "status": "error",
            "code": "EMAIL_MISMATCH",
            "message": "This invitation was issued to a different email address",
        }), 403

    try:
        profile = ensure_profile_for_user(user)
        existing = (
            db.session.query(OrganizationMember)
            .filter(
                OrganizationMember.organization_id == invitation.organization_id,
                OrganizationMember.user_id == profile.id,
            )
            .first()
        )
        if existing:
            existing.role = invitation.role
            existing.all_stores_access = bool(invitation.all_stores_access)
            existing.status = "active"
            existing.updated_at = now
        else:
            db.session.add(
                OrganizationMember(
                    organization_id=invitation.organization_id,
                    user_id=profile.id,
                    role=invitation.role,
                    all_stores_access=bool(invitation.all_stores_access),
                    status="active",
                    invited_by=invitation.invited_by,
                )
            )

        if invitation.store_id is not None:
            sm = (
                db.session.query(StoreMembership)
                .filter(
                    StoreMembership.store_id == invitation.store_id,
                    StoreMembership.user_id == profile.id,
                )
                .first()
            )
            if sm:
                sm.is_active = True
                sm.updated_at = now
            else:
                db.session.add(
                    StoreMembership(
                        organization_id=invitation.organization_id,
                        store_id=invitation.store_id,
                        user_id=profile.id,
                        is_active=True,
                    )
                )

        if profile.default_organization_id is None:
            profile.default_organization_id = invitation.organization_id
            profile.default_store_id = invitation.store_id

        invitation.status = "accepted"
        invitation.accepted_at = now
        invitation.updated_at = now

        record_audit_log(
            action="team.invitation_accepted",
            resource_type="invitation",
            resource_id=invitation.id,
            organization_id=invitation.organization_id,
            store_id=invitation.store_id,
            actor_user_id=profile.id,
            details={"role": invitation.role},
        )
        db.session.commit()
        invalidate_org_cache(invitation.organization_id)
        invalidate_authz_cache(invitation.organization_id)
        invalidate_user_cache(profile.id)
        schedule_workspace_warmup(
            current_app._get_current_object(),
            invitation.organization_id,
            invitation.store_id,
            force=True,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to accept invitation"}), 500

    return jsonify({
        "status": "success",
        "data": {
            "organization_id": str(invitation.organization_id),
            "store_id": str(invitation.store_id) if invitation.store_id else None,
            "role": invitation.role,
        },
    }), 200
