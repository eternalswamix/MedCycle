"""Medicine catalog API routes."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import uuid

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db, read_session
from app.models import InventoryBatch, Medicine, RiskAlert
from app.services.cache import invalidate_org_cache, read_cache
from app.services.org_context import get_authorized_context
from app.services.rbac import record_audit_log
from app.services.risk_engine import calculate_avg_daily_demand, evaluate_batch_risk
from app.services.security import (
    parse_decimal_value,
    parse_strict_int,
    parse_uuid_value,
    validate_category_name,
    validate_generic_name,
    validate_medicine_name,
    validate_strength,
)
from app.services.warmer import schedule_workspace_warmup

medicines_bp = Blueprint("medicines", __name__)

VALID_DOSAGE_FORMS = frozenset(
    {"tablet", "capsule", "syrup", "injection", "cream", "ointment", "drops", "inhaler", "powder", "other"}
)
VALID_UNIT_TYPES = frozenset(
    {"tablet", "capsule", "bottle", "vial", "strip", "piece", "pack", "tube", "sachet", "ampoule"}
)
VALID_STORAGE_CONDITIONS = frozenset({"room_temp", "refrigerated", "frozen"})


def _serialize_medicine(
    medicine: Medicine,
    total_active_stock: int = 0,
    earliest_expiry=None,
) -> dict:
    return {
        "id": str(medicine.id),
        "organization_id": str(medicine.organization_id),
        "store_id": str(medicine.store_id) if medicine.store_id else None,
        "name": medicine.name,
        "generic_name": medicine.generic_name,
        "dosage_form": medicine.dosage_form,
        "strength": medicine.strength,
        "unit_type": medicine.unit_type,
        "category": medicine.category,
        "storage_condition": medicine.storage_condition,
        "unit_cost": float(medicine.unit_cost or 0),
        "reorder_lead_time_days": medicine.reorder_lead_time_days,
        "total_active_stock": int(total_active_stock or 0),
        "earliest_expiry": (
            earliest_expiry.isoformat() if earliest_expiry else None
        ),
    }


def _normalize_strength(value: str | None) -> str:
    return "".join(str(value or "").split()).lower()


def _find_duplicate_medicine(
    *,
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    name: str,
    dosage_form: str,
    strength: str,
    exclude_id: uuid.UUID | None = None,
):
    query = db.session.query(Medicine).filter(
        Medicine.organization_id == org_id,
        func.lower(func.trim(Medicine.name)) == name.strip().lower(),
        func.lower(func.trim(Medicine.dosage_form)) == dosage_form.strip().lower(),
    )
    if store_id is not None:
        query = query.filter(Medicine.store_id == store_id)
    else:
        query = query.filter(Medicine.store_id.is_(None))
    if exclude_id is not None:
        query = query.filter(Medicine.id != exclude_id)

    norm_strength = _normalize_strength(strength)
    for candidate in query.all():
        if _normalize_strength(candidate.strength) == norm_strength:
            return candidate
    return None


@medicines_bp.route("/medicines", methods=["POST"])
def create_medicine():
    ctx, err_resp = get_authorized_context(
        required_permission="inventory.manage", require_active_store=True
    )
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    name, err = validate_medicine_name(data.get("name"), "name", required=True, max_len=150)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    generic_name, err = validate_generic_name(data.get("generic_name"), "generic_name", required=True, max_len=150)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    dosage_form = str(data.get("dosage_form") or "").strip().lower()
    if dosage_form not in VALID_DOSAGE_FORMS:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid dosage_form"}), 400

    strength, err = validate_strength(data.get("strength"), "strength", required=True, max_len=50)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    unit_type = str(data.get("unit_type") or "tablet").strip().lower()
    if unit_type not in VALID_UNIT_TYPES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid unit_type"}), 400

    category, err = validate_category_name(data.get("category"), "category", required=False, max_len=60)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    storage_condition = str(data.get("storage_condition") or "room_temp").strip().lower()
    if storage_condition not in VALID_STORAGE_CONDITIONS:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid storage_condition"}), 400

    raw_cost = data.get("unit_cost", 0)
    unit_cost, err = parse_decimal_value(raw_cost if raw_cost != "" else 0, "unit_cost", minimum=Decimal("0"))
    if err or unit_cost is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid unit_cost"}), 400

    raw_lead = data.get("reorder_lead_time_days", 7)
    lead_time_days, err = parse_strict_int(
        raw_lead if raw_lead not in (None, "") else 7,
        "reorder_lead_time_days",
        minimum=1,
        maximum=365,
    )
    if err or lead_time_days is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid reorder_lead_time_days"}), 400

    if _find_duplicate_medicine(
        org_id=org_id,
        store_id=store_id,
        name=name,
        dosage_form=dosage_form,
        strength=strength,
    ) is not None:
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"'{name}' ({dosage_form}, {strength}) already exists in this store catalog.",
        }), 409

    try:
        medicine = Medicine(
            id=uuid.uuid4(),
            organization_id=org_id,
            store_id=store_id,
            name=name,
            generic_name=generic_name,
            dosage_form=dosage_form,
            strength=strength,
            unit_type=unit_type,
            category=category,
            storage_condition=storage_condition,
            unit_cost=unit_cost,
            reorder_lead_time_days=lead_time_days,
        )

        db.session.add(medicine)

        record_audit_log(
            action="medicine.created",
            resource_type="medicine",
            resource_id=medicine.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"name": medicine.name},
        )
        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)

        return jsonify({
            "status": "success",
            "data": _serialize_medicine(medicine),
        }), 201

    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"'{name}' ({dosage_form}, {strength}) already exists in this store catalog.",
        }), 409

    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Could not save this medicine right now. Please try again in a moment.",
        }), 500


@medicines_bp.route("/medicines/<medicine_id>", methods=["PUT"])
def update_medicine(medicine_id):
    ctx, err_resp = get_authorized_context(required_permission="inventory.manage")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    med_uuid, err = parse_uuid_value(medicine_id, "medicine_id")
    if err or med_uuid is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid medicine_id"}), 400

    query = db.session.query(Medicine).filter(
        Medicine.id == med_uuid, Medicine.organization_id == org_id
    )
    if store_id is not None:
        query = query.filter(Medicine.store_id == store_id)
    medicine = query.first()
    if medicine is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Medicine not found for this store"}), 404

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    if "name" in data:
        val, err = validate_medicine_name(data.get("name"), "name", required=True, max_len=150)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        medicine.name = val

    if "generic_name" in data:
        val, err = validate_generic_name(data.get("generic_name"), "generic_name", required=True, max_len=150)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        medicine.generic_name = val

    if "dosage_form" in data:
        val = str(data.get("dosage_form") or "").strip().lower()
        if val not in VALID_DOSAGE_FORMS:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid dosage_form"}), 400
        medicine.dosage_form = val

    if "strength" in data:
        val, err = validate_strength(data.get("strength"), "strength", required=True, max_len=50)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        medicine.strength = val

    if "unit_type" in data:
        val = str(data.get("unit_type") or "").strip().lower()
        if val not in VALID_UNIT_TYPES:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid unit_type"}), 400
        medicine.unit_type = val

    if "category" in data:
        val, err = validate_category_name(data.get("category"), "category", required=False, max_len=60)
        if err:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        medicine.category = val

    if "storage_condition" in data:
        val = str(data.get("storage_condition") or "").strip().lower()
        if val not in VALID_STORAGE_CONDITIONS:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid storage_condition"}), 400
        medicine.storage_condition = val

    unit_cost_changed = False
    if "unit_cost" in data:
        val, err = parse_decimal_value(data.get("unit_cost"), "unit_cost", minimum=Decimal("0"))
        if err or val is None:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid unit_cost"}), 400
        if Decimal(str(medicine.unit_cost or 0)) != val:
            unit_cost_changed = True
        medicine.unit_cost = val

    if "reorder_lead_time_days" in data:
        val, err = parse_strict_int(data.get("reorder_lead_time_days"), "reorder_lead_time_days", minimum=1, maximum=365)
        if err or val is None:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid reorder_lead_time_days"}), 400
        medicine.reorder_lead_time_days = val

    if _find_duplicate_medicine(
        org_id=org_id,
        store_id=medicine.store_id,
        name=medicine.name,
        dosage_form=medicine.dosage_form,
        strength=medicine.strength,
        exclude_id=medicine.id,
    ) is not None:
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"Another medicine entry for '{medicine.name}' ({medicine.dosage_form}, {medicine.strength}) already exists in this store.",
        }), 409

    medicine.updated_at = datetime.now(timezone.utc)
    try:
        recomputed_batches = 0
        if unit_cost_changed:
            dep_batches_query = db.session.query(InventoryBatch).filter(
                InventoryBatch.organization_id == org_id,
                InventoryBatch.medicine_id == medicine.id,
                InventoryBatch.unit_cost.is_(None),
            )
            if store_id is not None:
                dep_batches_query = dep_batches_query.filter(InventoryBatch.store_id == store_id)
            dep_batches = dep_batches_query.all()
            if dep_batches:
                pre_demand = calculate_avg_daily_demand(
                    organization_id=org_id,
                    medicine_id=medicine.id,
                    store_id=medicine.store_id,
                )
                dep_ids = [b.id for b in dep_batches]
                alerts = (
                    db.session.query(RiskAlert)
                    .filter(
                        RiskAlert.organization_id == org_id,
                        RiskAlert.batch_id.in_(dep_ids),
                    )
                    .all()
                )
                alerts_by_batch = {a.batch_id: a for a in alerts}
                for b in dep_batches:
                    b_demand = (
                        pre_demand
                        if b.store_id == medicine.store_id
                        else calculate_avg_daily_demand(
                            organization_id=org_id,
                            medicine_id=medicine.id,
                            store_id=b.store_id,
                        )
                    )
                    evaluate_batch_risk(
                        batch=b,
                        organization_id=org_id,
                        medicine=medicine,
                        persist=True,
                        commit=False,
                        preloaded_demand=b_demand,
                        preloaded_alert=alerts_by_batch.get(b.id),
                        has_preloaded_alert=True,
                        flush_on_persist=False,
                    )
                recomputed_batches = len(dep_batches)

        record_audit_log(
            action="medicine.updated",
            resource_type="medicine",
            resource_id=medicine.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"name": medicine.name, "unit_cost_changed": unit_cost_changed, "risk_batches_updated": recomputed_batches},
        )
        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)
    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"Another medicine entry for '{medicine.name}' ({medicine.dosage_form}, {medicine.strength}) already exists in this store.",
        }), 409
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Could not update this medicine right now. Please try again in a moment.",
        }), 500

    return jsonify({"status": "success", "data": _serialize_medicine(medicine)}), 200


def medicines_cache_key(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    search: str = "",
    category: str = "",
) -> str:
    return f"medicines:org:{org_id}:store:{store_id or 'all'}:q:{search}:c:{category}"


def fetch_medicines_payload(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    search: str = "",
    category: str = "",
) -> dict:
    with read_session() as rdb:
        batch_filters = [
            InventoryBatch.organization_id == org_id,
            InventoryBatch.status == "active",
        ]
        if store_id is not None:
            batch_filters.append(InventoryBatch.store_id == store_id)

        batch_stats = (
            rdb.query(
                InventoryBatch.medicine_id.label("medicine_id"),
                func.sum(InventoryBatch.quantity_remaining).label("total_active_stock"),
                func.min(InventoryBatch.expiry_date).label("earliest_expiry"),
            )
            .filter(*batch_filters)
            .group_by(InventoryBatch.medicine_id)
            .subquery()
        )

        query = (
            rdb.query(
                Medicine,
                batch_stats.c.total_active_stock,
                batch_stats.c.earliest_expiry,
            )
            .outerjoin(batch_stats, Medicine.id == batch_stats.c.medicine_id)
            .filter(Medicine.organization_id == org_id)
        )
        if store_id is not None:
            query = query.filter(Medicine.store_id == store_id)

        if search:
            term = f"%{search}%"
            query = query.filter(
                or_(
                    Medicine.name.ilike(term),
                    Medicine.generic_name.ilike(term),
                )
            )

        if category:
            query = query.filter(Medicine.category.ilike(category))

        results = query.order_by(Medicine.name.asc()).all()

    data = [
        _serialize_medicine(medicine, total_active_stock, earliest_expiry)
        for medicine, total_active_stock, earliest_expiry in results
    ]
    return {
        "status": "success",
        "count": len(data),
        "data": data,
    }


@medicines_bp.route("/medicines", methods=["GET"])
def list_medicines():
    ctx, err_resp = get_authorized_context(required_permission="inventory.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    search = request.args.get("search", "").strip()
    category = request.args.get("category", "").strip()
    cache_key = medicines_cache_key(org_id, store_id, search=search, category=category)
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_medicines_payload(org_id, store_id, search=search, category=category),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200
