"""Forecast API routes for MediCycle AI."""

import uuid

from flask import Blueprint, jsonify, request
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db
from app.models import Medicine
from app.services.forecast_engine import (
    DEFAULT_HORIZON_DAYS,
    DEFAULT_WINDOW_DAYS,
    generate_forecast,
    generate_organization_forecasts,
    get_latest_forecast,
)
from app.services.org_context import get_validated_organization

forecast_bp = Blueprint("forecast", __name__)

MIN_HORIZON_DAYS = 1
MAX_HORIZON_DAYS = 365
MIN_WINDOW_DAYS = 1
MAX_WINDOW_DAYS = 90


def _parse_strict_positive_int(
    value, field_name: str, minimum: int, maximum: int
) -> tuple[int | None, tuple | None]:
    if isinstance(value, bool):
        return None, (
            jsonify({
                "status": "error",
                "message": f"{field_name} must be an integer",
            }),
            400,
        )

    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return None, (
            jsonify({
                "status": "error",
                "message": f"{field_name} must be an integer",
            }),
            400,
        )

    if isinstance(value, float) and not value.is_integer():
        return None, (
            jsonify({
                "status": "error",
                "message": f"{field_name} must be an integer",
            }),
            400,
        )

    if parsed < minimum or parsed > maximum:
        return None, (
            jsonify({
                "status": "error",
                "message": (
                    f"{field_name} must be between {minimum} and {maximum}"
                ),
            }),
            400,
        )

    return parsed, None


@forecast_bp.route("/forecast/generate", methods=["POST"])
def generate_forecast_endpoint():
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    if request.data:
        parsed_body = request.get_json(silent=True)
        if parsed_body is None or not isinstance(parsed_body, dict):
            return jsonify({
                "status": "error",
                "message": "Invalid JSON request body",
            }), 400
        data = parsed_body
    else:
        data = {}

    raw_horizon = data.get("horizon_days", DEFAULT_HORIZON_DAYS)
    if raw_horizon is None:
        raw_horizon = DEFAULT_HORIZON_DAYS
    horizon_days, horizon_err = _parse_strict_positive_int(
        raw_horizon, "horizon_days", MIN_HORIZON_DAYS, MAX_HORIZON_DAYS
    )
    if horizon_err is not None:
        return horizon_err

    raw_window = data.get("window_days", DEFAULT_WINDOW_DAYS)
    if raw_window is None:
        raw_window = DEFAULT_WINDOW_DAYS
    window_days, window_err = _parse_strict_positive_int(
        raw_window, "window_days", MIN_WINDOW_DAYS, MAX_WINDOW_DAYS
    )
    if window_err is not None:
        return window_err

    raw_medicine_id = data.get("medicine_id")
    if raw_medicine_id is not None and str(raw_medicine_id).strip() != "":
        try:
            medicine_uuid = uuid.UUID(str(raw_medicine_id))
        except (TypeError, ValueError):
            return jsonify({
                "status": "error",
                "message": "Invalid medicine_id UUID",
            }), 400

        medicine = (
            db.session.query(Medicine)
            .filter(
                Medicine.id == medicine_uuid,
                Medicine.organization_id == org_id,
            )
            .first()
        )
        if medicine is None:
            return jsonify({
                "status": "error",
                "message": "Medicine not found for this organization",
            }), 404

        try:
            result = generate_forecast(
                organization_id=org_id,
                medicine_id=medicine.id,
                horizon_days=horizon_days,
                window_days=window_days,
                medicine=medicine,
                persist=True,
                commit=True,
            )
        except (SQLAlchemyError, ValueError):
            db.session.rollback()
            return jsonify({
                "status": "error",
                "message": "Failed to generate forecast",
            }), 500

        return jsonify({
            "status": "success",
            "data": result,
        }), 201

    try:
        results = generate_organization_forecasts(
            organization_id=org_id,
            horizon_days=horizon_days,
            window_days=window_days,
            commit=True,
        )
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "message": "Failed to generate forecasts for organization",
        }), 500

    status_code = 201 if results else 200
    return jsonify({
        "status": "success",
        "generated_count": len(results),
        "data": results,
    }), status_code


@forecast_bp.route("/forecast/<medicine_id>", methods=["GET"])
def get_forecast_endpoint(medicine_id):
    organization, error_response = get_validated_organization()
    if error_response is not None:
        return error_response

    org_id = organization.id

    try:
        medicine_uuid = uuid.UUID(str(medicine_id))
    except (TypeError, ValueError):
        return jsonify({
            "status": "error",
            "message": "Invalid medicine_id UUID",
        }), 400

    medicine = (
        db.session.query(Medicine)
        .filter(
            Medicine.id == medicine_uuid,
            Medicine.organization_id == org_id,
        )
        .first()
    )
    if medicine is None:
        return jsonify({
            "status": "error",
            "message": "Medicine not found for this organization",
        }), 404

    try:
        result = get_latest_forecast(
            organization_id=org_id,
            medicine_id=medicine.id,
        )
    except (SQLAlchemyError, ValueError):
        return jsonify({
            "status": "error",
            "message": "Failed to fetch forecast",
        }), 500

    if result is None:
        return jsonify({
            "status": "error",
            "message": "No forecast found for this medicine",
        }), 404

    return jsonify({
        "status": "success",
        "data": result,
    }), 200
