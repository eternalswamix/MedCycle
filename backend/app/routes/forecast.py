"""Forecast API routes for MediCycle AI."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db, read_session
from app.models import Medicine
from app.services.forecast_engine import (
    DEFAULT_HORIZON_DAYS,
    DEFAULT_WINDOW_DAYS,
    generate_forecast,
    generate_organization_forecasts,
    get_latest_forecast,
)
from app.services.cache import invalidate_org_cache, read_cache
from app.services.org_context import get_authorized_context
from app.services.rbac import record_audit_log
from app.services.security import parse_uuid_value
from app.services.warmer import schedule_workspace_warmup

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
                "code": "VALIDATION_ERROR",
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
                "code": "VALIDATION_ERROR",
                "message": f"{field_name} must be an integer",
            }),
            400,
        )

    if isinstance(value, float) and not value.is_integer():
        return None, (
            jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": f"{field_name} must be an integer",
            }),
            400,
        )

    if parsed < minimum or parsed > maximum:
        return None, (
            jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": (
                    f"{field_name} must be between {minimum} and {maximum}"
                ),
            }),
            400,
        )

    return parsed, None


@forecast_bp.route("/forecast/generate", methods=["POST"])
def generate_forecast_endpoint():
    ctx, err_resp = get_authorized_context(required_permission="forecast.generate")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    if request.data:
        parsed_body = request.get_json(silent=True)
        if parsed_body is None or not isinstance(parsed_body, dict):
            return jsonify({
                "status": "error",
                "code": "INVALID_BODY",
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
        medicine_uuid, err = parse_uuid_value(raw_medicine_id, "medicine_id")
        if err or medicine_uuid is None:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": "Invalid medicine_id UUID",
            }), 400

        med_query = db.session.query(Medicine).filter(
            Medicine.id == medicine_uuid,
            Medicine.organization_id == org_id,
        )
        if store_id is not None:
            med_query = med_query.filter(Medicine.store_id == store_id)
        medicine = med_query.first()
        if medicine is None:
            return jsonify({
                "status": "error",
                "code": "NOT_FOUND",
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
                commit=False,
                store_id=store_id,
            )
            record_audit_log(
                action="forecast.generated",
                resource_type="forecast",
                resource_id=result.get("id"),
                organization_id=org_id,
                store_id=store_id,
                actor_user_id=ctx.user.id,
                details={"medicine_id": str(medicine.id), "horizon_days": horizon_days, "window_days": window_days},
            )
            db.session.commit()
            invalidate_org_cache(org_id)
            schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)
        except (SQLAlchemyError, ValueError):
            db.session.rollback()
            return jsonify({
                "status": "error",
                "code": "DATABASE_ERROR",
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
            commit=False,
            store_id=store_id,
        )
        record_audit_log(
            action="forecast.generated_batch",
            resource_type="forecast",
            organization_id=org_id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"generated_count": len(results), "horizon_days": horizon_days, "window_days": window_days},
        )
        db.session.commit()
        invalidate_org_cache(org_id)
        schedule_workspace_warmup(current_app._get_current_object(), org_id, store_id, force=True)
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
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
    ctx, err_resp = get_authorized_context(required_permission="forecast.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    medicine_uuid, err = parse_uuid_value(medicine_id, "medicine_id")
    if err or medicine_uuid is None:
        return jsonify({
            "status": "error",
            "code": "VALIDATION_ERROR",
            "message": "Invalid medicine_id UUID",
        }), 400

    cache_key = f"forecast:org:{org_id}:store:{store_id or 'all'}:med:{medicine_uuid}"
    app_obj = current_app._get_current_object()

    def _load_forecast():
        with read_session() as rdb:
            med_query = rdb.query(Medicine).filter(
                Medicine.id == medicine_uuid,
                Medicine.organization_id == org_id,
            )
            if store_id is not None:
                med_query = med_query.filter(Medicine.store_id == store_id)
            medicine = med_query.first()
            if medicine is None:
                return {"_err_status": 404, "code": "NOT_FOUND", "message": "Medicine not found for this organization"}

            result = get_latest_forecast(
                organization_id=org_id,
                medicine_id=medicine.id,
                store_id=store_id,
                medicine=medicine,
                session=rdb,
            )
            if result is None:
                return {"_err_status": 404, "code": "NOT_FOUND", "message": "No forecast found for this medicine"}
            return {"status": "success", "data": result}

    try:
        payload = read_cache.swr_fetch(
            cache_key,
            _load_forecast,
            fresh_ttl=60.0,
            stale_ttl=600.0,
            app=app_obj,
        )
    except (SQLAlchemyError, ValueError):
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to fetch forecast",
        }), 500

    if isinstance(payload, dict) and "_err_status" in payload:
        read_cache.invalidate_substring(cache_key)
        return jsonify({
            "status": "error",
            "code": payload["code"],
            "message": payload["message"],
        }), int(payload["_err_status"])

    return jsonify(payload), 200
