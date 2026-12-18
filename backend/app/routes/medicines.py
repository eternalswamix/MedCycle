import uuid

from flask import Blueprint, request, jsonify
from sqlalchemy import func, or_

from app.extensions import db
from app.models import Medicine, Organization, InventoryBatch
medicines_bp = Blueprint("medicines", __name__)

@medicines_bp.route("/medicines", methods=["POST"])
def create_medicine():
    org_header = request.headers.get("X-Organization-Id")

    if not org_header:
        return jsonify({"status": "error", "message": "X-Organization-Id required"}), 400

    try:
        org_id = uuid.UUID(org_header)
    except ValueError:
        return jsonify({"status": "error", "message": "Invalid organization UUID"}), 400

    if not db.session.get(Organization, org_id):
        return jsonify({"status": "error", "message": "Organization not found"}), 404

    data = request.get_json(silent=True) or {}

    required = ["name", "generic_name", "dosage_form", "strength"]
    missing = [field for field in required if not data.get(field)]

    if missing:
        return jsonify({"status": "error", "message": f"Missing fields: {missing}"}), 400

    try:
        medicine = Medicine(
            organization_id=org_id,
            name=data["name"],
            generic_name=data["generic_name"],
            dosage_form=data["dosage_form"],
            strength=data["strength"],
            unit_type=data.get("unit_type", "tablet"),
            category=data.get("category"),
            storage_condition=data.get("storage_condition", "room_temp"),
            unit_cost=data.get("unit_cost", 0),
            reorder_lead_time_days=data.get("reorder_lead_time_days", 7)
        )

        db.session.add(medicine)
        db.session.commit()

        return jsonify({
            "status": "success",
            "data": {
                "id": str(medicine.id),
                "name": medicine.name
            }
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({"status": "error", "message": str(e)}), 500

@medicines_bp.route("/medicines", methods=["GET"])

def list_medicines():
    org_header = request.headers.get("X-Organization-Id")

    if not org_header:
        return jsonify({
            "status": "error",
            "message": "X-Organization-Id required"
        }), 400

    try:
        org_id = uuid.UUID(org_header)
    except ValueError:
        return jsonify({
            "status": "error",
            "message": "Invalid organization UUID"
        }), 400

    if not db.session.get(Organization, org_id):
        return jsonify({
            "status": "error",
            "message": "Organization not found"
        }), 404

    search = request.args.get("search", "").strip()
    category = request.args.get("category", "").strip()

    batch_stats = (
        db.session.query(
            InventoryBatch.medicine_id.label("medicine_id"),
            func.sum(InventoryBatch.quantity_remaining).label("total_active_stock"),
            func.min(InventoryBatch.expiry_date).label("earliest_expiry")
        )
        .filter(
            InventoryBatch.organization_id == org_id,
            InventoryBatch.status == "active"
        )
        .group_by(InventoryBatch.medicine_id)
        .subquery()
    )

    query = (
        db.session.query(Medicine, batch_stats.c.total_active_stock, batch_stats.c.earliest_expiry)
        .outerjoin(
            batch_stats,
            Medicine.id == batch_stats.c.medicine_id
        )
        .filter(Medicine.organization_id == org_id)
    )

    if search:
        term = f"%{search}%"
        query = query.filter(
            or_(
                Medicine.name.ilike(term),
                Medicine.generic_name.ilike(term)
            )
        )

    if category:
        query = query.filter(Medicine.category.ilike(category))

    results = query.order_by(Medicine.name.asc()).all()

    data = []

    for medicine, total_active_stock, earliest_expiry in results:
        data.append({
            "id": str(medicine.id),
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
            )
        })

    return jsonify({
        "status": "success",
        "count": len(data),
        "data": data
    }), 200
