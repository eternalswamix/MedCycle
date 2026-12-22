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
            "medicine_unit_type": med.unit_type,
            "batch_id": str(batch.id) if batch else None,
            "batch_number": batch.batch_number if batch else None,
            "record_type": rec.record_type,
            "department_or_channel": rec.department_or_channel,
            "quantity": rec.quantity,
            "record_date": rec.record_date.isoformat() if rec.record_date else None,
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
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Please select a valid medicine to view its dispensing records.",
            }), 400

    cache_key = sales_cache_key(org_id, store_id, str(med_uuid) if med_uuid else None)
    app_obj = current_app._get_current_object()

    try:
        payload = read_cache.swr_fetch(
            cache_key,
            lambda: fetch_sales_payload(org_id, store_id, med_uuid=med_uuid),
            fresh_ttl=60.0,
            stale_ttl=600.0,
            app=app_obj,
        )
    except Exception:
        current_app.logger.exception("Failed to list dispensing and adjustment records")
        return jsonify({
            "status": "error",
            "code": "INTERNAL_ERROR",
            "message": "We could not load your dispensing history right now. Please try again in a moment.",
        }), 500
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
        return jsonify({
            "status": "error",
            "code": "INVALID_BODY",
            "message": "Please fill in the transaction details and try again.",
        }), 400

    med_uuid, err = parse_uuid_value(data.get("medicine_id"), "medicine_id")
    if err or med_uuid is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Please select a valid medicine before recording.",
        }), 400

    record_type = str(data.get("record_type") or "pharmacy_sale").strip()
    if record_type not in VALID_RECORD_TYPES:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Please choose Pharmacy Sale, Ward Usage, or Stock Write-off.",
        }), 400

    quantity, err = parse_strict_int(data.get("quantity"), "quantity", minimum=1, maximum=1_000_000)
    if err or quantity is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Please enter a valid whole-number quantity of at least 1.",
        }), 400

    if data.get("record_date"):
        record_date, err = parse_iso_date(data.get("record_date"), "record_date")
        if err or record_date is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Please choose a valid transaction date.",
            }), 400
    else:
        record_date = date.today()

    notes, err = clean_str(
        data.get("notes"),
        "notes",
        required=(record_type == "adjustment_writeoff"),
        max_len=500,
    )
    if err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": (
                "Please enter a short reason for this stock write-off."
                if record_type == "adjustment_writeoff" and not str(data.get("notes") or "").strip()
                else "Notes can be up to 500 characters without special control characters."
            ),
        }), 400

    channel, err = clean_str(data.get("department_or_channel"), "department_or_channel", required=False, max_len=80)
    if err:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Ward or sales channel name must be 80 characters or fewer.",
        }), 400

    deduction_mode = str(data.get("deduction_mode") or "").strip().lower()
    if deduction_mode not in ("", "fefo", "batch", "none"):
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Please select a valid batch stock deduction option.",
        }), 400

    try:
        med_query = db.session.query(Medicine).filter(
            Medicine.id == med_uuid, Medicine.organization_id == org_id
        )
        if store_id is not None:
            med_query = med_query.filter(Medicine.store_id == store_id)
        medicine = med_query.first()
        if medicine is None:
            return jsonify({
                "status": "error",
                "code": "NOT_FOUND",
                "message": "The selected medicine was not found in your store.",
            }), 404

        batch = None
        if data.get("batch_id"):
            batch_uuid, err = parse_uuid_value(data.get("batch_id"), "batch_id")
            if err or batch_uuid is None:
                return jsonify({
                    "status": "error",
                    "code": "VALIDATION_ERROR",
                    "message": "Please select a valid stock batch.",
                }), 400
            batch_query = db.session.query(InventoryBatch).filter(
                InventoryBatch.id == batch_uuid,
                InventoryBatch.organization_id == org_id,
                InventoryBatch.medicine_id == medicine.id,
            )
            if store_id is not None:
                batch_query = batch_query.filter(InventoryBatch.store_id == store_id)
            batch = batch_query.first()
            if batch is None:
                return jsonify({
                    "status": "error",
                    "code": "NOT_FOUND",
                    "message": "The selected batch could not be found for this medicine.",
                }), 404

            if record_type != "adjustment_writeoff" and (
                batch.status == "expired"
                or batch.status in UNSAFE_QUARANTINE_STATUSES
                or batch.expiry_date < date.today()
            ):
                return jsonify({
                    "status": "error",
                    "code": "SAFETY_BLOCK",
                    "message": "This batch is expired or under safety hold, so it cannot be dispensed or sold.",
                }), 400

            if quantity > batch.quantity_remaining:
                return jsonify({
                    "status": "error",
                    "code": "INSUFFICIENT_STOCK",
                    "message": f"You entered {quantity} units, but only {batch.quantity_remaining} units are left in batch {batch.batch_number}.",
                }), 400

        fefo_allocations: list[tuple[InventoryBatch, int]] = []
        if batch is None and deduction_mode == "fefo":
            eligible_query = db.session.query(InventoryBatch).filter(
                InventoryBatch.organization_id == org_id,
                InventoryBatch.medicine_id == medicine.id,
                InventoryBatch.quantity_remaining > 0,
            )
            if store_id is not None:
                eligible_query = eligible_query.filter(InventoryBatch.store_id == store_id)
            if record_type != "adjustment_writeoff":
                eligible_query = eligible_query.filter(
                    InventoryBatch.status == "active",
                    InventoryBatch.expiry_date >= date.today(),
                )
            else:
                eligible_query = eligible_query.filter(InventoryBatch.status != "depleted")

            eligible_batches = eligible_query.order_by(
                InventoryBatch.expiry_date.asc(),
                InventoryBatch.created_at.asc(),
            ).all()

            total_available = sum(int(b.quantity_remaining or 0) for b in eligible_batches)
            if total_available <= 0:
                return jsonify({
                    "status": "error",
                    "code": "INSUFFICIENT_STOCK",
                    "message": f"No active stock is available for {medicine.name}. Please add a batch first.",
                }), 400
            if quantity > total_available:
                return jsonify({
                    "status": "error",
                    "code": "INSUFFICIENT_STOCK",
                    "message": f"You entered {quantity} units, but only {total_available} units are available in stock.",
                }), 400

            remaining = quantity
            for candidate in eligible_batches:
                if remaining <= 0:
                    break
                take = min(int(candidate.quantity_remaining or 0), remaining)
                if take > 0:
                    fefo_allocations.append((candidate, take))
                    remaining -= take

        now_utc = datetime.now(timezone.utc)
        created_records: list[SalesRecord] = []
        deducted_summary: list[dict] = []
        evaluated_batch_ids: list[uuid.UUID] = []

        if batch is not None:
            allocations = [(batch, quantity)]
        elif fefo_allocations:
            allocations = fefo_allocations
        else:
            allocations = []

        if allocations:
            for target_batch, alloc_qty in allocations:
                rec = SalesRecord(
                    id=uuid.uuid4(),
                    organization_id=org_id,
                    store_id=store_id,
                    medicine_id=medicine.id,
                    batch_id=target_batch.id,
                    record_type=record_type,
                    department_or_channel=channel,
                    quantity=alloc_qty,
                    record_date=record_date,
                    notes=notes,
                )
                db.session.add(rec)
                created_records.append(rec)

                target_batch.quantity_remaining -= alloc_qty
                if target_batch.quantity_remaining == 0 and target_batch.status == "active":
                    target_batch.status = "depleted"
                target_batch.updated_at = now_utc
                deducted_summary.append({
                    "batch_id": str(target_batch.id),
                    "batch_number": target_batch.batch_number,
                    "quantity_deducted": alloc_qty,
                    "quantity_remaining": target_batch.quantity_remaining,
                })
                evaluated_batch_ids.append(target_batch.id)
        else:
            rec = SalesRecord(
                id=uuid.uuid4(),
                organization_id=org_id,
                store_id=store_id,
                medicine_id=medicine.id,
                batch_id=None,
                record_type=record_type,
                department_or_channel=channel,
                quantity=quantity,
                record_date=record_date,
                notes=notes,
            )
            db.session.add(rec)
            created_records.append(rec)

        db.session.flush()

        for target_batch, _ in allocations:
            evaluate_batch_risk(
                batch=target_batch,
                organization_id=org_id,
                medicine=medicine,
                persist=True,
                commit=False,
                flush_on_persist=False,
            )

        if record_type in ("pharmacy_sale", "hospital_ward_usage"):
            other_query = db.session.query(InventoryBatch).filter(
                InventoryBatch.organization_id == org_id,
                InventoryBatch.medicine_id == medicine.id,
                InventoryBatch.status == "active",
            )
            if store_id is not None:
                other_query = other_query.filter(InventoryBatch.store_id == store_id)
            if evaluated_batch_ids:
                other_query = other_query.filter(~InventoryBatch.id.in_(evaluated_batch_ids))
            for other_batch in other_query.all():
                evaluate_batch_risk(
                    batch=other_batch,
                    organization_id=org_id,
                    medicine=medicine,
                    persist=True,
                    commit=False,
                    flush_on_persist=False,
                )

        primary_record = created_records[0]
        record_audit_log(
            action="sales.recorded",
            resource_type="sales_record",
            resource_id=primary_record.id,
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={
                "record_type": record_type,
                "quantity": quantity,
                "medicine_id": str(medicine.id),
                "deduction_mode": deduction_mode or ("batch" if batch else "none"),
                "batches_affected": len(deducted_summary),
            },
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Failed to save dispensing/adjustment transaction")
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "We couldn't save this transaction right now. Please check your entries and try again.",
        }), 500

    try:
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)
    except Exception:
        current_app.logger.warning("Post-sale cache refresh skipped", exc_info=True)

    return jsonify({
        "status": "success",
        "data": {
            "id": str(primary_record.id),
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_id": str(batch.id) if batch else (deducted_summary[0]["batch_id"] if len(deducted_summary) == 1 else None),
            "record_type": primary_record.record_type,
            "quantity": quantity,
            "record_date": primary_record.record_date.isoformat(),
            "records_created": len(created_records),
            "deductions": deducted_summary,
        },
    }), 201
