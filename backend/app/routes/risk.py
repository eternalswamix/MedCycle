"""Expiry Risk API routes."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import uuid

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import case, func
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db, read_session
from app.models import InventoryBatch, Medicine, RiskAlert
from app.services.cache import invalidate_org_cache, read_cache
from app.services.org_context import get_authorized_context
from app.services.rbac import record_audit_log
from app.services.risk_engine import evaluate_organization_risks
from app.services.security import parse_uuid_value
from app.services.warmer import schedule_workspace_warmup

risk_bp = Blueprint("risk", __name__)

RISK_CATEGORIES = ("LOW", "MEDIUM", "HIGH", "EXPIRED", "QUARANTINE")
VALID_RISK_LEVELS = frozenset(RISK_CATEGORIES)
URGENT_RISK_LEVELS = frozenset({"HIGH", "EXPIRED", "QUARANTINE"})


def risk_summary_cache_key(org_id: uuid.UUID, store_id: uuid.UUID | None) -> str:
    return f"risk_summary:org:{org_id}:store:{store_id or 'all'}"


def risk_alerts_cache_key(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    normalized_risk_level: str | None = None,
    include_resolved: bool = False,
) -> str:
    return f"risk_alerts:org:{org_id}:store:{store_id or 'all'}:lvl:{normalized_risk_level or 'all'}:res:{include_resolved}"


def fetch_risk_summary_payload(org_id: uuid.UUID, store_id: uuid.UUID | None) -> dict:
    with read_session() as rdb:
        filters = [
            RiskAlert.organization_id == org_id,
            RiskAlert.is_resolved.is_(False),
        ]
        if store_id is not None:
            filters.append(RiskAlert.store_id == store_id)

        grouped_rows = (
            rdb.query(
                RiskAlert.risk_level,
                func.count(RiskAlert.id),
                func.coalesce(func.sum(RiskAlert.estimated_remaining_stock), 0),
                func.coalesce(func.sum(RiskAlert.estimated_value_at_risk), 0),
            )
            .filter(*filters)
            .group_by(RiskAlert.risk_level)
            .all()
        )

    counts = {category: 0 for category in RISK_CATEGORIES}
    total_urgent_units = Decimal("0.00")
    total_value_at_risk = Decimal("0.00")
    total_actionable_value = Decimal("0.00")
    total_urgent_value = Decimal("0.00")

    for level, count_val, units_val, value_val in grouped_rows:
        if level in counts:
            counts[level] = int(count_val)
        units_dec = Decimal(str(units_val or 0))
        value_dec = Decimal(str(value_val or 0))
        total_value_at_risk += value_dec
        if level != "LOW":
            total_actionable_value += value_dec
        if level in URGENT_RISK_LEVELS:
            total_urgent_units += units_dec
            total_urgent_value += value_dec

    return {
        "status": "success",
        "data": {
            "counts": counts,
            "total_alerts": sum(counts.values()),
            "total_urgent_units_at_risk": float(round(total_urgent_units, 2)),
            "total_estimated_value_at_risk_inr": float(
                round(total_value_at_risk, 2)
            ),
            "total_actionable_value_at_risk_inr": float(
                round(total_actionable_value, 2)
            ),
            "total_urgent_value_at_risk_inr": float(
                round(total_urgent_value, 2)
            ),
            "currency": "INR",
        },
    }


def fetch_risk_alerts_payload(
    org_id: uuid.UUID,
    store_id: uuid.UUID | None,
    normalized_risk_level: str | None = None,
    include_resolved: bool = False,
) -> dict:
    priority_order = case(
        (RiskAlert.risk_level == "EXPIRED", 1),
        (RiskAlert.risk_level == "QUARANTINE", 2),
        (RiskAlert.risk_level == "HIGH", 3),
        (RiskAlert.risk_level == "MEDIUM", 4),
        (RiskAlert.risk_level == "LOW", 5),
        else_=6,
    )

    with read_session() as rdb:
        query = (
            rdb.query(RiskAlert, InventoryBatch, Medicine)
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
        if store_id is not None:
            query = query.filter(RiskAlert.store_id == store_id)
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
            "organization_id": str(alert.organization_id),
            "store_id": str(alert.store_id) if alert.store_id else None,
            "batch_id": str(batch.id),
            "batch_number": batch.batch_number,
            "batch_status": batch.status,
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

    return {
        "status": "success",
        "count": len(data),
        "data": data,
    }


@risk_bp.route("/risk/summary", methods=["GET"])
def get_risk_summary():
    ctx, err_resp = get_authorized_context(required_permission="risk.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    cache_key = risk_summary_cache_key(org_id, store_id)
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_risk_summary_payload(org_id, store_id),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@risk_bp.route("/risk/alerts", methods=["GET"])
def get_risk_alerts():
    ctx, err_resp = get_authorized_context(required_permission="risk.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None

    risk_level_param = request.args.get("risk_level")
    normalized_risk_level = None
    if risk_level_param is not None and risk_level_param.strip() != "":
        normalized_risk_level = risk_level_param.strip().upper()
        if normalized_risk_level not in VALID_RISK_LEVELS:
            return jsonify({
                "status": "error",
                "code": "VALIDATION_ERROR",
                "message": (
                    "Invalid risk_level. Must be one of: "
                    + ", ".join(RISK_CATEGORIES)
                ),
            }), 400

    include_resolved = (
        request.args.get("include_resolved", "").strip().lower() == "true"
    )
    cache_key = risk_alerts_cache_key(
        org_id,
        store_id,
        normalized_risk_level=normalized_risk_level,
        include_resolved=include_resolved,
    )
    app_obj = current_app._get_current_object()

    payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_risk_alerts_payload(
            org_id,
            store_id,
            normalized_risk_level=normalized_risk_level,
            include_resolved=include_resolved,
        ),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(payload), 200


@risk_bp.route("/risk/analyze", methods=["POST"])
def analyze_organization_risk():
    ctx, err_resp = get_authorized_context(required_permission="risk.analyze")
    if err_resp is not None or ctx is None:
        return err_resp

    store_id = ctx.store.id if ctx.store else None
    try:
        results = evaluate_organization_risks(
            organization_id=ctx.organization.id,
            store_id=store_id,
            commit=False,
        )
        record_audit_log(
            action="risk.analyzed",
            resource_type="risk_alert",
            organization_id=ctx.organization.id,
            store_id=store_id,
            actor_user_id=ctx.user.id,
            details={"analyzed_count": len(results)},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except (SQLAlchemyError, ValueError):
        db.session.rollback()
        return jsonify({
            "status": "error",
            "code": "DATABASE_ERROR",
            "message": "Failed to analyze organization risk",
        }), 500

    return jsonify({
        "status": "success",
        "analyzed_count": len(results),
        "data": results,
    }), 200


@risk_bp.route("/risk/alerts/<alert_id>/resolve", methods=["PATCH"])
def resolve_risk_alert(alert_id):
    ctx, err_resp = get_authorized_context(required_permission="risk.analyze")
    if err_resp is not None or ctx is None:
        return err_resp

    alert_uuid, err = parse_uuid_value(alert_id, "alert_id")
    if err or alert_uuid is None:
        return jsonify({"status": "error", "code": "VALIDATION_ERROR", "message": err or "Invalid alert_id"}), 400

    query = db.session.query(RiskAlert).filter(
        RiskAlert.id == alert_uuid,
        RiskAlert.organization_id == ctx.organization.id,
    )
    if ctx.store is not None:
        query = query.filter(RiskAlert.store_id == ctx.store.id)

    alert = query.first()
    if alert is None:
        return jsonify({"status": "error", "code": "NOT_FOUND", "message": "Risk alert not found"}), 404

    data = request.get_json(silent=True) or {}
    resolved = bool(data.get("is_resolved", True))

    try:
        alert.is_resolved = resolved
        alert.evaluated_at = datetime.now(timezone.utc)
        record_audit_log(
            action="risk.alert_resolved" if resolved else "risk.alert_reopened",
            resource_type="risk_alert",
            resource_id=alert.id,
            organization_id=ctx.organization.id,
            store_id=ctx.store.id if ctx.store else None,
            actor_user_id=ctx.user.id,
            details={"is_resolved": resolved},
        )
        db.session.commit()
        invalidate_org_cache(ctx.organization.id)
        schedule_workspace_warmup(
            current_app._get_current_object(),
            ctx.organization.id,
            ctx.store.id if ctx.store else None,
            force=True,
        )
    except SQLAlchemyError:
        db.session.rollback()
        return jsonify({"status": "error", "code": "DATABASE_ERROR", "message": "Failed to update alert status"}), 500

    return jsonify({
        "status": "success",
        "data": {
            "id": str(alert.id),
            "is_resolved": bool(alert.is_resolved),
        },
    }), 200
