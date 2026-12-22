"""Inventory Batch API routes."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db, read_session
from app.models import InventoryBatch, Medicine, RiskAlert
from app.services.cache import invalidate_org_cache, read_cache
from app.services.org_context import get_authorized_context
from app.services.rbac import has_permission, record_audit_log
from app.services.risk_engine import UNSAFE_QUARANTINE_STATUSES, evaluate_batch_risk
from app.services.security import (
    parse_decimal_value,
    parse_iso_date,
    parse_strict_int,
    parse_uuid_value,
    validate_batch_number,
    validate_business_name,
)
from app.services.warmer import schedule_workspace_warmup

batches_bp = Blueprint("batches", __name__)

VALID_BATCH_STATUSES = frozenset(
    {
        "active",
        "depleted",
        "expired",
        "recalled",
        "improperly_stored",
        "quarantined",
    }
)


def _serialize_batch_with_risk(batch: InventoryBatch, medicine: Medicine, risk_result: dict) -> dict:
    return {
        "status": "success",
        "data": {
            "id": str(batch.id),
            "organization_id": str(batch.organization_id),
            "store_id": str(batch.store_id) if batch.store_id else None,
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_number": batch.batch_number,
            "quantity_received": batch.quantity_received,
            "quantity_remaining": batch.quantity_remaining,
            "manufacture_date": (
                batch.manufacture_date.isoformat() if batch.manufacture_date else None
            ),
            "expiry_date": batch.expiry_date.isoformat(),
            "supplier_name": batch.supplier_name,
            "unit_cost": float(batch.unit_cost) if batch.unit_cost is not None else None,
            "status": batch.status,
            "risk_preview": {
                "days_to_expiry": risk_result["days_to_expiry"],
                "estimated_remaining_stock": risk_result[
                    "estimated_remaining_stock"
                ],
                "risk_level": risk_result["risk_level"],
            },
        },
    }


def batches_cache_key(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    medicine_id: str | None = None,
    status: str | None = None,
) -> str:
    return f"batches:org:{org_id}:store:{store_id or 'all'}:m:{medicine_id or ''}:s:{status or ''}"


def fetch_batches_payload(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    medicine_uuid: uuid.UUID | None = None,
    status_clean: str | None = None,
) -> dict:
    with read_session() as rdb:
        query = (
            rdb.query(InventoryBatch, Medicine, RiskAlert)
            .join(
                Medicine,
                (InventoryBatch.medicine_id == Medicine.id)
                & (Medicine.organization_id == org_id),
            )
            .outerjoin(
                RiskAlert,
                (RiskAlert.batch_id == InventoryBatch.id)
                & (RiskAlert.organization_id == org_id),
            )
            .filter(InventoryBatch.organization_id == org_id)
        )
        if store_id is not None:
            query = query.filter(InventoryBatch.store_id == store_id)
        if medicine_uuid is not None:
            query = query.filter(InventoryBatch.medicine_id == medicine_uuid)
        if status_clean:
            query = query.filter(InventoryBatch.status == status_clean)

        results = query.order_by(InventoryBatch.expiry_date.asc()).all()

    today = date.today()
    data = []
    for batch, medicine, risk in results:
        data.append({
            "id": str(batch.id),
            "organization_id": str(batch.organization_id),
            "store_id": str(batch.store_id) if batch.store_id else None,
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_number": batch.batch_number,
            "quantity_received": batch.quantity_received,
            "quantity_remaining": batch.quantity_remaining,
            "manufacture_date": (
                batch.manufacture_date.isoformat() if batch.manufacture_date else None
            ),
            "expiry_date": batch.expiry_date.isoformat(),
            "days_to_expiry": (batch.expiry_date - today).days,
            "supplier_name": batch.supplier_name,
            "unit_cost": float(batch.unit_cost) if batch.unit_cost is not None else None,
            "status": batch.status,
            "risk_level": risk.risk_level if risk else None,
        })

    return {
        "status": "success",
        "count": len(data),
        "data": data,
    }


@batches_bp.route("/batches", methods=["GET"])
def get_batches():
    ctx, err_resp = get_authorized_context(required_permission="batch.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    medicine_id = request.args.get("medicine_id")
    status = request.args.get("status")

    medicine_uuid = None
    if medicine_id:
        medicine_uuid, err = parse_uuid_value(medicine_id, "medicine_id")
        if err or medicine_uuid is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid medicine_id",
            }), 400

    status_clean = None
    if status:
        status_clean = status.strip()
        if status_clean not in VALID_BATCH_STATUSES:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid batch status",
            }), 400

    cache_key = batches_cache_key(
        org_id,
        store_id,
        medicine_id=str(medicine_uuid) if medicine_uuid else None,
        status=status_clean,
    )
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_batches_payload(
            org_id,
            store_id,
            medicine_uuid=medicine_uuid,
            status_clean=status_clean,
        ),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@batches_bp.route("/batches", methods=["POST"])
def create_batch():
    ctx, err_resp = get_authorized_context(
        required_permission="batch.create", require_active_store=True
    )
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "code": "INVALID_BODY",
            "message": "JSON request body is required",
        }), 400

    required = ["medicine_id", "batch_number", "quantity_received", "expiry_date"]
    missing = [
        field
        for field in required
        if data.get(field) is None or str(data.get(field)).strip() == ""
    ]
    if missing:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": f"Missing required fields: {missing}",
        }), 400

    medicine_id, err = parse_uuid_value(data["medicine_id"], "medicine_id")
    if err or medicine_id is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid medicine_id UUID",
        }), 400

    med_query = db.session.query(Medicine).filter(
        Medicine.id == medicine_id, Medicine.organization_id == org_id
    )
    if store_id is not None:
        med_query = med_query.filter(Medicine.store_id == store_id)
    medicine = med_query.first()
    if not medicine:
        return jsonify({
            "status": "error",
            "code": "NOT_FOUND",
            "message": "Medicine not found for this organization",
        }), 404

    quantity_received, err = parse_strict_int(
        data["quantity_received"], "quantity_received", minimum=1, maximum=10_000_000
    )
    if err or quantity_received is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": err or "quantity_received must be greater than 0",
        }), 400

    if data.get("quantity_remaining") is not None and str(data.get("quantity_remaining")).strip() != "":
        quantity_remaining, err = parse_strict_int(
            data["quantity_remaining"], "quantity_remaining", minimum=0, maximum=quantity_received
        )
        if err or quantity_remaining is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "quantity_remaining must be between 0 and quantity_received",
            }), 400
    else:
        quantity_remaining = quantity_received

    expiry_date, err = parse_iso_date(data["expiry_date"], "expiry_date")
    if err or expiry_date is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid expiry_date format (expected YYYY-MM-DD)",
        }), 400

    manufacture_date = None
    if data.get("manufacture_date") is not None and str(data["manufacture_date"]).strip() != "":
        manufacture_date, err = parse_iso_date(data["manufacture_date"], "manufacture_date")
        if err or manufacture_date is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid manufacture_date format (expected YYYY-MM-DD)",
            }), 400
        if expiry_date <= manufacture_date:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "expiry_date must be after manufacture_date",
            }), 400

    unit_cost = None
    if data.get("unit_cost") is not None and str(data.get("unit_cost")).strip() != "":
        unit_cost, err = parse_decimal_value(data["unit_cost"], "unit_cost", minimum=Decimal("0"))
        if err:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": err,
            }), 400

    status = str(data.get("status", "active")).strip()
    if status not in VALID_BATCH_STATUSES:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid batch status",
        }), 400

    if status in UNSAFE_QUARANTINE_STATUSES and not has_permission(ctx.effective_role, "batch.quarantine"):
        return jsonify({
            "status": "error",
            "code": "FORBIDDEN",
            "message": "Only pharmacists, admins, or owners can set quarantine statuses",
        }), 403

    batch_number, err = validate_batch_number(data["batch_number"], "batch_number", required=True)
    if err or not batch_number:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid batch_number"}), 400

    supplier_name, err = validate_business_name(
        data.get("supplier_name"), "supplier_name", required=False, min_len=2, max_len=120
    )
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    # Enforce strict organization-wide batch_number uniqueness (case-insensitive, trimmed).
    existing_batch = (
        db.session.query(InventoryBatch, Medicine)
        .join(Medicine, InventoryBatch.medicine_id == Medicine.id)
        .filter(
            InventoryBatch.organization_id == org_id,
            func.upper(func.trim(InventoryBatch.batch_number)) == batch_number.upper(),
        )
        .first()
    )
    if existing_batch is not None:
        dup_batch, dup_med = existing_batch
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"Batch number '{dup_batch.batch_number}' already exists for {dup_med.name}. Batch numbers must always be unique.",
        }), 409

    try:
        batch = InventoryBatch(
            id=uuid.uuid4(),
            organization_id=org_id,
            store_id=store_id,
            medicine_id=medicine.id,
            batch_number=batch_number,
            quantity_received=quantity_received,
            quantity_remaining=quantity_remaining,
            manufacture_date=manufacture_date,
            expiry_date=expiry_date,
            supplier_name=supplier_name,
            unit_cost=unit_cost,
            status=status,
        )

        db.session.add(batch)

        risk_result = evaluate_batch_risk(
            batch=batch,
            organization_id=org_id,
            medicine=medicine,
            persist=True,
            commit=False,
            preloaded_alert=None,
            has_preloaded_alert=True,
            flush_on_persist=False,
        )

        record_audit_log(
            action="batch.created",
            resource_type="inventory_batch",
            resource_id=batch.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"batch_number": batch.batch_number, "quantity_received": quantity_received},
        )

        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)

        return jsonify(_serialize_batch_with_risk(batch, medicine, risk_result)), 201

    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "CONFLICT",
            "message": f"Batch number '{batch_number}' already exists. Batch numbers must always be unique.",
        }), 409

    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to create batch and evaluate risk",
        }), 500


@batches_bp.route("/batches/<batch_id>", methods=["PUT"])
def update_batch(batch_id):
    ctx, err_resp = get_authorized_context(required_permission="batch.update")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    batch_uuid, err = parse_uuid_value(batch_id, "batch_id")
    if err or batch_uuid is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid batch_id UUID",
        }), 400

    batch_query = db.session.query(InventoryBatch).filter(
        InventoryBatch.id == batch_uuid,
        InventoryBatch.organization_id == org_id,
    )
    if store_id is not None:
        batch_query = batch_query.filter(InventoryBatch.store_id == store_id)
    batch = batch_query.first()
    if not batch:
        return jsonify({
            "status": "error",
            "code": "NOT_FOUND",
            "message": "Batch not found for this organization",
        }), 404

    medicine = (
        db.session.query(Medicine)
        .filter(
            Medicine.id == batch.medicine_id,
            Medicine.organization_id == org_id,
        )
        .first()
    )
    if not medicine:
        return jsonify({
            "status": "error",
            "code": "NOT_FOUND",
            "message": "Medicine not found for this organization",
        }), 404

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "code": "INVALID_BODY",
            "message": "JSON request body is required",
        }), 400

    has_qty = "quantity_remaining" in data
    has_status = "status" in data
    if not has_qty and not has_status:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "At least one of quantity_remaining or status is required",
        }), 400

    new_quantity_remaining = batch.quantity_remaining
    if has_qty:
        if data["quantity_remaining"] is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "quantity_remaining cannot be null",
            }), 400
        new_quantity_remaining, err = parse_strict_int(
            data["quantity_remaining"],
            "quantity_remaining",
            minimum=0,
            maximum=batch.quantity_received,
        )
        if err or new_quantity_remaining is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": (
                    "quantity_remaining must be an integer between 0 and quantity_received"
                ),
            }), 400

    new_status = batch.status
    if has_status:
        if not isinstance(data["status"], str) or not data["status"].strip():
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid batch status",
            }), 400
        new_status = data["status"].strip()
        if new_status not in VALID_BATCH_STATUSES:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid batch status",
            }), 400
        if (
            new_status in UNSAFE_QUARANTINE_STATUSES
            and new_status != batch.status
            and not has_permission(ctx.effective_role, "batch.quarantine")
        ):
            return jsonify({
                "status": "error",
                "code": "FORBIDDEN",
                "message": "Only pharmacists, admins, or owners can mark a batch as recalled, improperly stored, or quarantined",
            }), 403

    try:
        batch.quantity_remaining = new_quantity_remaining
        batch.status = new_status
        batch.updated_at = datetime.now(timezone.utc)

        risk_result = evaluate_batch_risk(
            batch=batch,
            organization_id=org_id,
            medicine=medicine,
            persist=True,
            commit=False,
            flush_on_persist=False,
        )

        record_audit_log(
            action="batch.updated",
            resource_type="inventory_batch",
            resource_id=batch.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"quantity_remaining": new_quantity_remaining, "status": new_status},
        )

        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)

        return jsonify(_serialize_batch_with_risk(batch, medicine, risk_result)), 200

    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to update batch and evaluate risk",
        }), 500
