
import uuid
from flask import Blueprint, request, jsonify
from app.extensions import db
from app.models import Medicine, Organization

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
