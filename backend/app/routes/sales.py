"""Sales, hospital ward usage, and adjustment write-off routes."""

from __future__ import annotations

from datetime import date, datetime, timezone
import uuid

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db, read_session
from app.models import InventoryBatch, Medicine, SalesRecord
from app.services.cache import invalidate_org_cache, read_cache
from app.services.org_context import get_authorized_context
from app.services.rbac import record_audit_log
from app.services.risk_engine import UNSAFE_QUARANTINE_STATUSES, evaluate_batch_risk
from app.services.security import (
    clean_str,
    parse_iso_date,
    parse_strict_int,
    parse_uuid_value,
)
from app.services.warmer import schedule_workspace_warmup

sales_bp = Blueprint("sales", __name__)

VALID_RECORD_TYPES = frozenset(
    {"pharmacy_sale", "hospital_ward_usage", "adjustment_writeoff"}
)


def sales_cache_key(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    medicine_id: str | None = None,
) -> str:
    return f"sales:org:{org_id}:store:{store_id or 'all'}:m:{medicine_id or ''}"


def fetch_sales_payload(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    med_uuid: uuid.UUID | None = None,
) -> dict:
    with read_session() as rdb:
        query = (
            rdb.query(SalesRecord, Medicine, InventoryBatch)
            .join(
                Medicine,
                (SalesRecord.medicine_id == Medicine.id)
                & (Medicine.organization_id == org_id),
            )
            .outerjoin(
                InventoryBatch,
                (SalesRecord.batch_id == InventoryBatch.id)
                & (InventoryBatch.organization_id == org_id),
            )
            .filter(SalesRecord.organization_id == org_id)
        )
        if store_id is not None:
            query = query.filter(SalesRecord.store_id == store_id)
        if med_uuid is not None:
            query = query.filter(SalesRecord.medicine_id == med_uuid)

        rows = (
            query.order_by(SalesRecord.record_date.desc(), SalesRecord.created_at.desc())
            .limit(100)
            .all()
        )

    data = [
        {
            "id": str(rec.id),
            "organization_id": str(rec.organization_id),
            "store_id": str(rec.store_id) if rec.store_id else None,
            "medicine_id": str(med.id),
            "medicine_name": med.name,
            "batch_id": str(batch.id) if batch else None,
            "batch_number": batch.batch_number if batch else None,
            "record_type": rec.record_type,
            "department_or_channel": rec.department_or_channel,
            "quantity": rec.quantity,
            "record_date": rec.record_date.isoformat(),
            "notes": rec.notes,
            "created_at": rec.created_at.isoformat() if rec.created_at else None,
        }
        for rec, med, batch in rows
    ]
    return {"status": "success", "count": len(data), "data": data}


@sales_bp.route("/sales", methods=["GET"])
def list_sales():
    ctx, err_resp = get_authorized_context(required_permission="sales.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    medicine_id = request.args.get("medicine_id")
    med_uuid = None
    if medicine_id:
        med_uuid, err = parse_uuid_value(medicine_id, "medicine_id")
        if err or med_uuid is None:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid medicine_id"}), 400

    cache_key = sales_cache_key(org_id, store_id, str(med_uuid) if med_uuid else None)
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_sales_payload(org_id, store_id, med_uuid=med_uuid),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@sales_bp.route("/sales", methods=["POST"])
def create_sale_record():
    ctx, err_resp = get_authorized_context(
        required_permission="sales.record", require_active_store=True
    )
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"status": "error", "code": "INVALID_BODY", "message": "JSON request body is required"}), 400

    med_uuid, err = parse_uuid_value(data.get("medicine_id"), "medicine_id")
    if err or med_uuid is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "medicine_id is required"}), 400

    med_query = db.session.query(Medicine).filter(
        Medicine.id == med_uuid, Medicine.organization_id == org_id
    )
    if store_id is not None:
        med_query = med_query.filter(Medicine.store_id == store_id)
    medicine = med_query.first()
    if medicine is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Medicine not found for this store"}), 404

    record_type = str(data.get("record_type") or "pharmacy_sale").strip()
    if record_type not in VALID_RECORD_TYPES:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": "Invalid record_type"}), 400

    quantity, err = parse_strict_int(data.get("quantity"), "quantity", minimum=1, maximum=1_000_000)
    if err or quantity is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid quantity"}), 400

    if data.get("record_date"):
        record_date, err = parse_iso_date(data.get("record_date"), "record_date")
        if err or record_date is None:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
    else:
        record_date = date.today()

    notes, err = clean_str(data.get("notes"), "notes", required=(record_type == "adjustment_writeoff"), max_len=500)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    channel, err = clean_str(data.get("department_or_channel"), "department_or_channel", required=False, max_len=80)
    if err:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400

    batch = None
    if data.get("batch_id"):
        batch_uuid, err = parse_uuid_value(data.get("batch_id"), "batch_id")
        if err or batch_uuid is None:
            return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err}), 400
        batch_query = db.session.query(InventoryBatch).filter(
            InventoryBatch.id == batch_uuid,
            InventoryBatch.organization_id == org_id,
            InventoryBatch.medicine_id == medicine.id,
        )
        if store_id is not None:
            batch_query = batch_query.filter(InventoryBatch.store_id == store_id)
        batch = batch_query.first()
        if batch is None:
            return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Batch not found for this medicine and store"}), 404

        if record_type != "adjustment_writeoff" and (
            batch.status == "expired"
            or batch.status in UNSAFE_QUARANTINE_STATUSES
            or batch.expiry_date < date.today()
        ):
            return jsonify({
                "status": "error",
                "code": "SAFETY_BLOCK",
                "message": "Cannot dispense or sell from an expired or quarantined batch",
            }), 400

        if quantity > batch.quantity_remaining:
            return jsonify({
                "status": "error",
                "code": "INSUFFICIENT_STOCK",
                "message": f"Requested quantity ({quantity}) exceeds batch remaining stock ({batch.quantity_remaining})",
            }), 400

    try:
        record = SalesRecord(
            id=uuid.uuid4(),
            organization_id=org_id,
            store_id=store_id,
            medicine_id=medicine.id,
            batch_id=batch.id if batch else None,
            record_type=record_type,
            department_or_channel=channel,
            quantity=quantity,
            record_date=record_date,
            notes=notes,
        )
        db.session.add(record)

        if batch is not None:
            batch.quantity_remaining -= quantity
            if batch.quantity_remaining == 0 and batch.status == "active":
                batch.status = "depleted"
            batch.updated_at = datetime.now(timezone.utc)
            evaluate_batch_risk(
                batch=batch,
                organization_id=org_id,
                medicine=medicine,
                persist=True,
                commit=False,
                flush_on_persist=False,
            )

        record_audit_log(
            action="sales.recorded",
            resource_type="sales_record",
            resource_id=record.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"record_type": record_type, "quantity": quantity, "medicine_id": str(medicine.id)},
        )
        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to record transaction"}), 500

    return jsonify({
        "status": "success",
        "data": {
            "id": str(record.id),
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_id": str(batch.id) if batch else None,
            "record_type": record.record_type,
            "quantity": record.quantity,
            "record_date": record.record_date.isoformat(),
        },
    }), 201
