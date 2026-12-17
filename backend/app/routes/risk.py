from decimal import Decimal

from flask import Blueprint, jsonify, request
from sqlalchemy import case, func
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db
from app.models import InventoryBatch, Medicine, RiskAlert
from app.services.org_context import get_validated_organization
from app.services.risk_engine import evaluate_organization_risks

risk_bp = Blueprint("risk", __name__)

RISK_CATEGORIES = ("LOW", "MEDIUM", "HIGH", "EXPIRED", "QUARANTINE")
VALID_RISK_LEVELS = frozenset(RISK_CATEGORIES)
URGENT_RISK_LEVELS = frozenset({"HIGH", "EXPIRED", "QUARANTINE"})


@risk_bp.route("/risk/summary", methods=["GET"])
def get_risk_summary():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    grouped_rows = (
        db.session.query(
            RiskAlert.risk_level,
            func.count(RiskAlert.id),
            func.coalesce(func.sum(RiskAlert.estimated_remaining_stock), 0),
            func.coalesce(func.sum(RiskAlert.estimated_value_at_risk), 0),
        )
        .filter(
            RiskAlert.organization_id == org_id,
            RiskAlert.is_resolved.is_(False),
        )
        .group_by(RiskAlert.risk_level)
        .all()
    )

    counts = {category: 0 for category in RISK_CATEGORIES}
    total_urgent_units = Decimal("0.00")
    total_value_at_risk = Decimal("0.00")

    for level, count_val, units_val, value_val in grouped_rows:
        if level in counts:
            counts[level] = int(count_val)
        units_dec = Decimal(str(units_val or 0))
        value_dec = Decimal(str(value_val or 0))
        total_value_at_risk += value_dec
        if level in URGENT_RISK_LEVELS:
            total_urgent_units += units_dec

    return jsonify({
        "status": "success",
        "data": {
            "counts": counts,
            "total_alerts": sum(counts.values()),
            "total_urgent_units_at_risk": float(round(total_urgent_units, 2)),
            "total_estimated_value_at_risk_inr": float(
                round(total_value_at_risk, 2)
            ),
            "currency": "INR",
        },
    }), 200


@risk_bp.route("/risk/alerts", methods=["GET"])
def get_risk_alerts():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    risk_level_param = request.args.get("risk_level")
    normalized_risk_level = None
    if risk_level_param is not None and risk_level_param.strip() != "":
        normalized_risk_level = risk_level_param.strip().upper()
        if normalized_risk_level not in VALID_RISK_LEVELS:
            return jsonify({
                "status": "error",
                "message": (
                    "Invalid risk_level. Must be one of: "
                    + ", ".join(RISK_CATEGORIES)
                ),
            }), 400

    include_resolved = (
        request.args.get("include_resolved", "").strip().lower() == "true"
    )

    priority_order = case(
        (RiskAlert.risk_level == "EXPIRED", 1),
        (RiskAlert.risk_level == "QUARANTINE", 2),
        (RiskAlert.risk_level == "HIGH", 3),
        (RiskAlert.risk_level == "MEDIUM", 4),
        (RiskAlert.risk_level == "LOW", 5),
        else_=6,
    )

    query = (
        db.session.query(RiskAlert, InventoryBatch, Medicine)
        .join(
            InventoryBatch,
            (RiskAlert.batch_id == InventoryBatch.id)
            & (InventoryBatch.organization_id == org_id),
        )
        .join(
            Medicine,
            (RiskAlert.medicine_id == Medicine.id)
            & (Medicine.organization_id == org_id),
        )
        .filter(RiskAlert.organization_id == org_id)
    )

    if not include_resolved:
        query = query.filter(RiskAlert.is_resolved.is_(False))

    if normalized_risk_level is not None:
        query = query.filter(RiskAlert.risk_level == normalized_risk_level)

    rows = query.order_by(
        priority_order.asc(),
        RiskAlert.days_to_expiry.asc(),
        RiskAlert.estimated_value_at_risk.desc(),
    ).all()

    data = []
    for alert, batch, medicine in rows:
        data.append({
            "id": str(alert.id),
            "batch_id": str(batch.id),
            "batch_number": batch.batch_number,
            "medicine_id": str(medicine.id),
            "medicine_name": medicine.name,
            "expiry_date": batch.expiry_date.isoformat(),
            "days_to_expiry": alert.days_to_expiry,
            "quantity_remaining": batch.quantity_remaining,
            "avg_daily_demand": float(alert.avg_daily_demand),
            "expected_usage_before_expiry": float(
                alert.expected_usage_before_expiry
            ),
            "estimated_remaining_stock": float(alert.estimated_remaining_stock),
            "waste_ratio": float(alert.waste_ratio),
            "estimated_value_at_risk": float(alert.estimated_value_at_risk),
            "risk_level": alert.risk_level,
            "recommendation": alert.recommendation,
            "is_resolved": bool(alert.is_resolved),
            "evaluated_at": (
                alert.evaluated_at.isoformat() if alert.evaluated_at else None
            ),
        })

    return jsonify({
        "status": "success",
        "count": len(data),
        "data": data,
    }), 200


@risk_bp.route("/risk/analyze", methods=["POST"])
def analyze_organization_risk():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    try:
        results = evaluate_organization_risks(
            organization_id=organization.id,
            commit=True,
        )
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "message": "Failed to analyze organization risk",
        }), 500

    return jsonify({
        "status": "success",
        "analyzed_count": len(results),
        "data": results,
    }), 200
