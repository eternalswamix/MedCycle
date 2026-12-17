from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
import uuid

from flask import Blueprint, jsonify, request
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.extensions import db
from app.models import InventoryBatch, Medicine, RiskAlert
from app.services.org_context import get_validated_organization
from app.services.risk_engine import evaluate_batch_risk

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


@batches_bp.route("/batches", methods=["GET"])
def get_batches():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    query = (
        db.session.query(InventoryBatch, Medicine, RiskAlert)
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

    medicine_id = request.args.get("medicine_id")
    status = request.args.get("status")

    if medicine_id:
        try:
            medicine_uuid = uuid.UUID(medicine_id)
        except ValueError:
            return jsonify({
                "status": "error",
                "message": "Invalid medicine_id",
            }), 400

        query = query.filter(InventoryBatch.medicine_id == medicine_uuid)

    if status:
        query = query.filter(InventoryBatch.status == status)

    results = query.order_by(InventoryBatch.expiry_date.asc()).all()

    data = []
    for batch, medicine, risk in results:
        data.append({
            "id": str(batch.id),
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_number": batch.batch_number,
            "quantity_remaining": batch.quantity_remaining,
            "expiry_date": batch.expiry_date.isoformat(),
            "days_to_expiry": (batch.expiry_date - date.today()).days,
            "status": batch.status,
            "risk_level": risk.risk_level if risk else None,
        })

    return jsonify({
        "status": "success",
        "count": len(data),
        "data": data,
    }), 200


@batches_bp.route("/batches", methods=["POST"])
def create_batch():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id
    data = request.get_json(silent=True) or {}

    required = ["medicine_id", "batch_number", "quantity_received", "expiry_date"]
    missing = [
        field
        for field in required
        if data.get(field) is None or str(data.get(field)).strip() == ""
    ]
    if missing:
        return jsonify({
            "status": "error",
            "message": f"Missing required fields: {missing}",
        }), 400

    try:
        medicine_id = uuid.UUID(str(data["medicine_id"]))
    except (ValueError, TypeError):
        return jsonify({
            "status": "error",
            "message": "Invalid medicine_id UUID",
        }), 400

    medicine = (
        db.session.query(Medicine)
        .filter(Medicine.id == medicine_id, Medicine.organization_id == org_id)
        .first()
    )
    if not medicine:
        return jsonify({
            "status": "error",
            "message": "Medicine not found for this organization",
        }), 404

    try:
        quantity_received = int(data["quantity_received"])
    except (ValueError, TypeError):
        return jsonify({
            "status": "error",
            "message": "quantity_received must be an integer",
        }), 400

    if quantity_received <= 0:
        return jsonify({
            "status": "error",
            "message": "quantity_received must be greater than 0",
        }), 400

    if data.get("quantity_remaining") is not None:
        try:
            quantity_remaining = int(data["quantity_remaining"])
        except (ValueError, TypeError):
            return jsonify({
                "status": "error",
                "message": "quantity_remaining must be an integer",
            }), 400
        if quantity_remaining < 0 or quantity_remaining > quantity_received:
            return jsonify({
                "status": "error",
                "message": "quantity_remaining must be between 0 and quantity_received",
            }), 400
    else:
        quantity_remaining = quantity_received

    try:
        expiry_date = date.fromisoformat(str(data["expiry_date"]))
    except (ValueError, TypeError):
        return jsonify({
            "status": "error",
            "message": "Invalid expiry_date format (expected YYYY-MM-DD)",
        }), 400

    manufacture_date = None
    if data.get("manufacture_date") is not None and str(data["manufacture_date"]).strip() != "":
        try:
            manufacture_date = date.fromisoformat(str(data["manufacture_date"]))
        except (ValueError, TypeError):
            return jsonify({
                "status": "error",
                "message": "Invalid manufacture_date format (expected YYYY-MM-DD)",
            }), 400
        if expiry_date <= manufacture_date:
            return jsonify({
                "status": "error",
                "message": "expiry_date must be after manufacture_date",
            }), 400

    unit_cost = None
    if data.get("unit_cost") is not None:
        try:
            unit_cost = Decimal(str(data["unit_cost"]))
        except (InvalidOperation, ValueError, TypeError):
            return jsonify({
                "status": "error",
                "message": "Invalid unit_cost value",
            }), 400
        if unit_cost < 0:
            return jsonify({
                "status": "error",
                "message": "unit_cost must be non-negative",
            }), 400

    status = str(data.get("status", "active")).strip()
    if status not in VALID_BATCH_STATUSES:
        return jsonify({
            "status": "error",
            "message": "Invalid batch status",
        }), 400

    batch_number = str(data["batch_number"]).strip()

    try:
        batch = InventoryBatch(
            organization_id=org_id,
            medicine_id=medicine.id,
            batch_number=batch_number,
            quantity_received=quantity_received,
            quantity_remaining=quantity_remaining,
            manufacture_date=manufacture_date,
            expiry_date=expiry_date,
            supplier_name=data.get("supplier_name"),
            unit_cost=unit_cost,
            status=status,
        )

        db.session.add(batch)
        db.session.flush()

        risk_result = evaluate_batch_risk(
            batch=batch,
            organization_id=org_id,
            medicine=medicine,
            persist=True,
            commit=False,
        )

        db.session.commit()

        return jsonify(_serialize_batch_with_risk(batch, medicine, risk_result)), 201

    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "status": "error",
            "message": "Batch with this batch_number already exists for this medicine",
        }), 409

    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "message": "Failed to create batch and evaluate risk",
        }), 500


def _serialize_batch_with_risk(batch, medicine, risk_result):
    return {
        "status": "success",
        "data": {
            "id": str(batch.id),
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "batch_number": batch.batch_number,
            "quantity_received": batch.quantity_received,
            "quantity_remaining": batch.quantity_remaining,
            "expiry_date": batch.expiry_date.isoformat(),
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


def _parse_strict_int(value):
    if isinstance(value, bool):
        raise ValueError("Boolean is not a valid integer")
    return int(value)


@batches_bp.route("/batches/<batch_id>", methods=["PUT"])
def update_batch(batch_id):
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    try:
        batch_uuid = uuid.UUID(str(batch_id))
    except (ValueError, TypeError):
        return jsonify({
            "status": "error",
            "message": "Invalid batch_id UUID",
        }), 400

    batch = (
        db.session.query(InventoryBatch)
        .filter(
            InventoryBatch.id == batch_uuid,
            InventoryBatch.organization_id == org_id,
        )
        .first()
    )
    if not batch:
        return jsonify({
            "status": "error",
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
            "message": "Medicine not found for this organization",
        }), 404

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({
            "status": "error",
            "message": "JSON request body is required",
        }), 400

    has_qty = "quantity_remaining" in data
    has_status = "status" in data
    if not has_qty and not has_status:
        return jsonify({
            "status": "error",
            "message": "At least one of quantity_remaining or status is required",
        }), 400

    new_quantity_remaining = batch.quantity_remaining
    if has_qty:
        if data["quantity_remaining"] is None:
            return jsonify({
                "status": "error",
                "message": "quantity_remaining cannot be null",
            }), 400
        try:
            new_quantity_remaining = _parse_strict_int(
                data["quantity_remaining"]
            )
        except (ValueError, TypeError):
            return jsonify({
                "status": "error",
                "message": "quantity_remaining must be an integer",
            }), 400
        if (
            new_quantity_remaining < 0
            or new_quantity_remaining > batch.quantity_received
        ):
            return jsonify({
                "status": "error",
                "message": (
                    "quantity_remaining must be between 0 and quantity_received"
                ),
            }), 400

    new_status = batch.status
    if has_status:
        if not isinstance(data["status"], str) or not data["status"].strip():
            return jsonify({
                "status": "error",
                "message": "Invalid batch status",
            }), 400
        new_status = data["status"].strip()
        if new_status not in VALID_BATCH_STATUSES:
            return jsonify({
                "status": "error",
                "message": "Invalid batch status",
            }), 400

    try:
        batch.quantity_remaining = new_quantity_remaining
        batch.status = new_status
        batch.updated_at = datetime.now(timezone.utc)

        db.session.flush()

        risk_result = evaluate_batch_risk(
            batch=batch,
            organization_id=org_id,
            medicine=medicine,
            persist=True,
            commit=False,
        )

        db.session.commit()

        return jsonify(_serialize_batch_with_risk(batch, medicine, risk_result)), 200

    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "message": "Failed to update batch and evaluate risk",
        }), 500
