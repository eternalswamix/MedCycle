"""Combined Dashboard summary API route to minimize remote DB round-trips."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
import uuid

from flask import Blueprint, current_app, jsonify
from sqlalchemy import case, func, select, text

from app.extensions import db, read_session
from app.models import InventoryBatch, Medicine, RiskAlert, SalesRecord
from app.services.cache import read_cache
from app.services.org_context import get_authorized_context

dashboard_bp = Blueprint("dashboard", __name__)

RISK_CATEGORIES = ("LOW", "MEDIUM", "HIGH", "EXPIRED", "QUARANTINE")
URGENT_RISK_LEVELS = frozenset({"HIGH", "EXPIRED", "QUARANTINE"})
CONSUMPTION_RECORD_TYPES = ("pharmacy_sale", "hospital_ward_usage")


def dashboard_cache_key(org_id: uuid.UUID, store_id: uuid.UUID | None) -> str:
    return f"dashboard:org:{org_id}:store:{store_id or 'all'}"


def _build_daily_movement_90d(
    today: date,
    daily_rows: list[tuple[str, int, int]],
) -> list[dict]:
    by_day = {
        iso: (int(disp or 0), int(writeoff or 0))
        for iso, disp, writeoff in daily_rows
    }
    series: list[dict] = []
    for offset in range(89, -1, -1):
        d = today - timedelta(days=offset)
        iso = d.isoformat()
        dispensed, writeoff = by_day.get(iso, (0, 0))
        series.append({
            "date": iso,
            "dispensed_units": dispensed,
            "writeoff_units": writeoff,
            "total_outflow": dispensed + writeoff,
        })
    return series


def _format_top_medicines(raw_top: list[dict], total_dispensed_all: int) -> list[dict]:
    formatted: list[dict] = []
    for row in raw_top:
        units = int(row.get("total_units") or 0)
        share_pct = (
            max(1, round((units / total_dispensed_all) * 100))
            if total_dispensed_all > 0 and units > 0
            else 0
        )
        formatted.append({
            "medicine_id": str(row["medicine_id"]),
            "medicine_name": row["medicine_name"],
            "total_units": units,
            "share_pct": share_pct,
        })
    return formatted


def fetch_dashboard_summary_payload(org_id: uuid.UUID, store_id: uuid.UUID | None) -> dict:
    """Build the dashboard summary payload in 1 PostgreSQL round-trip via AUTOCOMMIT read session."""
    counts = {category: 0 for category in RISK_CATEGORIES}
    breakdown = {
        category: {"count": 0, "units": 0.0, "value_inr": 0.0}
        for category in RISK_CATEGORIES
    }
    total_urgent_units = Decimal("0.00")
    total_value_at_risk = Decimal("0.00")
    total_actionable_value = Decimal("0.00")
    total_urgent_value = Decimal("0.00")

    today = date.today()
    plus_7 = today + timedelta(days=7)
    plus_15 = today + timedelta(days=15)
    plus_30 = today + timedelta(days=30)
    plus_60 = today + timedelta(days=60)
    since_90d = today - timedelta(days=89)

    with read_session() as rdb:
        bind = rdb.get_bind()
        is_postgres = bind is not None and bind.dialect.name == "postgresql"

        if is_postgres:
            store_filter = " AND store_id = :store_id" if store_id is not None else ""
            ib_store_filter = " AND ib.store_id = :store_id" if store_id is not None else ""
            ra_store_filter = " AND ra.store_id = :store_id" if store_id is not None else ""
            sr_store_filter = " AND sr.store_id = :store_id" if store_id is not None else ""
            params: dict[str, object] = {
                "org_id": org_id,
                "today": today,
                "plus_7": plus_7,
                "plus_15": plus_15,
                "plus_30": plus_30,
                "plus_60": plus_60,
                "since_90d": since_90d,
            }
            if store_id is not None:
                params["store_id"] = store_id

            sql = text(
                f"""
                SELECT
                    (SELECT count(*) FROM medicines WHERE organization_id = :org_id{store_filter}) AS medicine_count,
                    (SELECT count(*) FROM inventory_batches WHERE organization_id = :org_id{store_filter}) AS batch_count,
                    (SELECT count(*) FROM risk_alerts WHERE organization_id = :org_id AND is_resolved = true{store_filter}) AS resolved_alerts_count,
                    COALESCE((
                        SELECT json_agg(json_build_object(
                            'risk_level', s.risk_level,
                            'cnt', s.cnt,
                            'units', s.units,
                            'val', s.val
                        ))
                        FROM (
                            SELECT risk_level,
                                   count(*) AS cnt,
                                   coalesce(sum(estimated_remaining_stock), 0) AS units,
                                   coalesce(sum(estimated_value_at_risk), 0) AS val
                            FROM risk_alerts
                            WHERE organization_id = :org_id AND is_resolved = false{store_filter}
                            GROUP BY risk_level
                        ) s
                    ), '[]'::json) AS risk_groups,
                    COALESCE((
                        SELECT json_agg(t)
                        FROM (
                            SELECT ra.id::text AS id,
                                   ib.id::text AS batch_id,
                                   ib.batch_number,
                                   m.id::text AS medicine_id,
                                   m.name AS medicine_name,
                                   ra.days_to_expiry,
                                   ra.risk_level,
                                   ra.estimated_value_at_risk
                            FROM risk_alerts ra
                            JOIN inventory_batches ib ON ra.batch_id = ib.id AND ib.organization_id = :org_id
                            JOIN medicines m ON ra.medicine_id = m.id AND m.organization_id = :org_id
                            WHERE ra.organization_id = :org_id AND ra.is_resolved = false{ra_store_filter}
                            ORDER BY CASE ra.risk_level
                                       WHEN 'EXPIRED' THEN 1
                                       WHEN 'QUARANTINE' THEN 2
                                       WHEN 'HIGH' THEN 3
                                       WHEN 'MEDIUM' THEN 4
                                       WHEN 'LOW' THEN 5
                                       ELSE 6
                                     END ASC,
                                     ra.days_to_expiry ASC,
                                     ra.estimated_value_at_risk DESC
                            LIMIT 5
                        ) t
                    ), '[]'::json) AS top_alerts,
                    (
                        SELECT json_build_object(
                            'total_stock_value', coalesce(sum(CASE WHEN ib.status = 'active' AND ib.quantity_remaining > 0 THEN ib.quantity_remaining * coalesce(ib.unit_cost, m.unit_cost, 0) ELSE 0 END), 0),
                            'total_active_units', coalesce(sum(CASE WHEN ib.status = 'active' AND ib.quantity_remaining > 0 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'healthy_units', coalesce(sum(CASE WHEN ib.status = 'active' AND ib.quantity_remaining > 0 AND ib.expiry_date > :plus_30 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'expiring_30_count', count(*) FILTER (WHERE ib.status = 'active' AND ib.quantity_remaining > 0 AND ib.expiry_date >= :today AND ib.expiry_date <= :plus_30),
                            'expiring_7_count', count(*) FILTER (WHERE ib.status = 'active' AND ib.quantity_remaining > 0 AND ib.expiry_date >= :today AND ib.expiry_date <= :plus_7),
                            'b_le_7', coalesce(sum(CASE WHEN ib.quantity_remaining > 0 AND ib.expiry_date <= :plus_7 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'b_8_15', coalesce(sum(CASE WHEN ib.quantity_remaining > 0 AND ib.expiry_date > :plus_7 AND ib.expiry_date <= :plus_15 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'b_16_30', coalesce(sum(CASE WHEN ib.quantity_remaining > 0 AND ib.expiry_date > :plus_15 AND ib.expiry_date <= :plus_30 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'b_31_60', coalesce(sum(CASE WHEN ib.quantity_remaining > 0 AND ib.expiry_date > :plus_30 AND ib.expiry_date <= :plus_60 THEN ib.quantity_remaining ELSE 0 END), 0),
                            'b_gt_60', coalesce(sum(CASE WHEN ib.quantity_remaining > 0 AND ib.expiry_date > :plus_60 THEN ib.quantity_remaining ELSE 0 END), 0)
                        )
                        FROM inventory_batches ib
                        JOIN medicines m ON ib.medicine_id = m.id AND m.organization_id = :org_id
                        WHERE ib.organization_id = :org_id{ib_store_filter}
                    ) AS stock_metrics,
                    coalesce((
                        SELECT sum(sr.quantity)
                        FROM sales_records sr
                        WHERE sr.organization_id = :org_id
                          AND sr.record_type IN ('pharmacy_sale', 'hospital_ward_usage'){sr_store_filter}
                    ), 0) AS total_dispensed_all,
                    COALESCE((
                        SELECT json_agg(tm)
                        FROM (
                            SELECT m.id::text AS medicine_id,
                                   m.name AS medicine_name,
                                   coalesce(sum(sr.quantity), 0) AS total_units
                            FROM sales_records sr
                            JOIN medicines m ON sr.medicine_id = m.id AND m.organization_id = :org_id
                            WHERE sr.organization_id = :org_id
                              AND sr.record_type IN ('pharmacy_sale', 'hospital_ward_usage'){sr_store_filter}
                            GROUP BY m.id, m.name
                            ORDER BY total_units DESC, m.name ASC
                            LIMIT 5
                        ) tm
                    ), '[]'::json) AS top_medicines,
                    COALESCE((
                        SELECT json_agg(dm)
                        FROM (
                            SELECT sr.record_date::text AS d,
                                   coalesce(sum(CASE WHEN sr.record_type IN ('pharmacy_sale', 'hospital_ward_usage') THEN sr.quantity ELSE 0 END), 0) AS dispensed_units,
                                   coalesce(sum(CASE WHEN sr.record_type = 'adjustment_writeoff' THEN sr.quantity ELSE 0 END), 0) AS writeoff_units
                            FROM sales_records sr
                            WHERE sr.organization_id = :org_id
                              AND sr.record_date >= :since_90d
                              AND sr.record_date <= :today{sr_store_filter}
                            GROUP BY sr.record_date
                            ORDER BY sr.record_date ASC
                        ) dm
                    ), '[]'::json) AS daily_rows
                """
            )
            row = rdb.execute(sql, params).first()
            medicine_count = int(row[0] or 0) if row else 0
            batch_count = int(row[1] or 0) if row else 0
            resolved_alerts_count = int(row[2] or 0) if row else 0
            risk_groups = (row[3] or []) if row else []
            raw_alerts = (row[4] or []) if row else []
            raw_stock = (row[5] or {}) if row else {}
            total_dispensed_all = int(row[6] or 0) if row else 0
            raw_top_meds = (row[7] or []) if row else []
            raw_daily_rows = (row[8] or []) if row else []

            for grp in risk_groups:
                level = grp.get("risk_level")
                units_dec = Decimal(str(grp.get("units") or 0))
                value_dec = Decimal(str(grp.get("val") or 0))
                if level in counts:
                    cnt_val = int(grp.get("cnt") or 0)
                    counts[level] = cnt_val
                    breakdown[level] = {
                        "count": cnt_val,
                        "units": float(round(units_dec, 2)),
                        "value_inr": float(round(value_dec, 2)),
                    }
                total_value_at_risk += value_dec
                if level != "LOW":
                    total_actionable_value += value_dec
                if level in URGENT_RISK_LEVELS:
                    total_urgent_units += units_dec
                    total_urgent_value += value_dec

            top_alerts = [
                {
                    "id": str(a["id"]),
                    "batch_id": str(a["batch_id"]),
                    "batch_number": a["batch_number"],
                    "medicine_id": str(a["medicine_id"]),
                    "medicine_name": a["medicine_name"],
                    "days_to_expiry": int(a["days_to_expiry"]),
                    "risk_level": a["risk_level"],
                    "estimated_value_at_risk": float(a["estimated_value_at_risk"]),
                }
                for a in raw_alerts
            ]

            stock_metrics = {
                "total_stock_value": float(round(Decimal(str(raw_stock.get("total_stock_value") or 0)), 2)),
                "total_active_units": int(raw_stock.get("total_active_units") or 0),
                "healthy_units": int(raw_stock.get("healthy_units") or 0),
                "expiring_30_count": int(raw_stock.get("expiring_30_count") or 0),
                "expiring_7_count": int(raw_stock.get("expiring_7_count") or 0),
                "expiry_buckets": [
                    int(raw_stock.get("b_le_7") or 0),
                    int(raw_stock.get("b_8_15") or 0),
                    int(raw_stock.get("b_16_30") or 0),
                    int(raw_stock.get("b_31_60") or 0),
                    int(raw_stock.get("b_gt_60") or 0),
                ],
            }
            top_medicines = _format_top_medicines(raw_top_meds, total_dispensed_all)
            daily_movement_90d = _build_daily_movement_90d(
                today,
                [
                    (str(d["d"]), int(d.get("dispensed_units") or 0), int(d.get("writeoff_units") or 0))
                    for d in raw_daily_rows
                ],
            )
        else:
            med_filters = [Medicine.organization_id == org_id]
            batch_filters = [InventoryBatch.organization_id == org_id]
            alert_filters = [
                RiskAlert.organization_id == org_id,
                RiskAlert.is_resolved.is_(False),
            ]
            resolved_filters = [
                RiskAlert.organization_id == org_id,
                RiskAlert.is_resolved.is_(True),
            ]
            sales_filters = [SalesRecord.organization_id == org_id]
            if store_id is not None:
                med_filters.append(Medicine.store_id == store_id)
                batch_filters.append(InventoryBatch.store_id == store_id)
                alert_filters.append(RiskAlert.store_id == store_id)
                resolved_filters.append(RiskAlert.store_id == store_id)
                sales_filters.append(SalesRecord.store_id == store_id)

            med_count_sq = select(func.count(Medicine.id)).where(*med_filters).scalar_subquery()
            batch_count_sq = select(func.count(InventoryBatch.id)).where(*batch_filters).scalar_subquery()
            resolved_count_sq = select(func.count(RiskAlert.id)).where(*resolved_filters).scalar_subquery()

            grouped_rows = (
                rdb.query(
                    med_count_sq.label("medicine_count"),
                    batch_count_sq.label("batch_count"),
                    resolved_count_sq.label("resolved_alerts_count"),
                    RiskAlert.risk_level,
                    func.count(RiskAlert.id),
                    func.coalesce(func.sum(RiskAlert.estimated_remaining_stock), 0),
                    func.coalesce(func.sum(RiskAlert.estimated_value_at_risk), 0),
                )
                .filter(*alert_filters)
                .group_by(RiskAlert.risk_level)
                .all()
            )

            if grouped_rows:
                medicine_count = int(grouped_rows[0][0] or 0)
                batch_count = int(grouped_rows[0][1] or 0)
                resolved_alerts_count = int(grouped_rows[0][2] or 0)
            else:
                counts_row = rdb.query(med_count_sq, batch_count_sq, resolved_count_sq).first()
                medicine_count = int(counts_row[0] or 0) if counts_row else 0
                batch_count = int(counts_row[1] or 0) if counts_row else 0
                resolved_alerts_count = int(counts_row[2] or 0) if counts_row else 0

            for _, _, _, level, count_val, units_val, value_val in grouped_rows:
                units_dec = Decimal(str(units_val or 0))
                value_dec = Decimal(str(value_val or 0))
                if level in counts:
                    cnt_int = int(count_val)
                    counts[level] = cnt_int
                    breakdown[level] = {
                        "count": cnt_int,
                        "units": float(round(units_dec, 2)),
                        "value_inr": float(round(value_dec, 2)),
                    }
                total_value_at_risk += value_dec
                if level != "LOW":
                    total_actionable_value += value_dec
                if level in URGENT_RISK_LEVELS:
                    total_urgent_units += units_dec
                    total_urgent_value += value_dec

            priority_order = case(
                (RiskAlert.risk_level == "EXPIRED", 1),
                (RiskAlert.risk_level == "QUARANTINE", 2),
                (RiskAlert.risk_level == "HIGH", 3),
                (RiskAlert.risk_level == "MEDIUM", 4),
                (RiskAlert.risk_level == "LOW", 5),
                else_=6,
            )

            top_alert_rows = (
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
                .filter(*alert_filters)
                .order_by(
                    priority_order.asc(),
                    RiskAlert.days_to_expiry.asc(),
                    RiskAlert.estimated_value_at_risk.desc(),
                )
                .limit(5)
                .all()
            )

            top_alerts = [
                {
                    "id": str(alert.id),
                    "batch_id": str(batch.id),
                    "batch_number": batch.batch_number,
                    "medicine_id": str(medicine.id),
                    "medicine_name": medicine.name,
                    "days_to_expiry": alert.days_to_expiry,
                    "risk_level": alert.risk_level,
                    "estimated_value_at_risk": float(alert.estimated_value_at_risk),
                }
                for alert, batch, medicine in top_alert_rows
            ]

            batch_rows = (
                rdb.query(
                    InventoryBatch.status,
                    InventoryBatch.quantity_remaining,
                    InventoryBatch.expiry_date,
                    InventoryBatch.unit_cost,
                    Medicine.unit_cost,
                )
                .join(
                    Medicine,
                    (InventoryBatch.medicine_id == Medicine.id)
                    & (Medicine.organization_id == org_id),
                )
                .filter(*batch_filters)
                .all()
            )
            stock_val = Decimal("0.00")
            active_units = 0
            healthy_units = 0
            exp30 = 0
            exp7 = 0
            buckets = [0, 0, 0, 0, 0]
            for st, qty_rem, exp_dt, b_cost, m_cost in batch_rows:
                qty = int(qty_rem or 0)
                if qty <= 0:
                    continue
                days = (exp_dt - today).days if exp_dt else None
                if st == "active":
                    active_units += qty
                    unit_c = Decimal(str(b_cost if b_cost is not None else (m_cost or 0)))
                    stock_val += Decimal(qty) * unit_c
                    if days is None or days > 30:
                        healthy_units += qty
                    if days is not None and 0 <= days <= 30:
                        exp30 += 1
                        if days <= 7:
                            exp7 += 1
                if days is not None:
                    if days <= 7:
                        buckets[0] += qty
                    elif days <= 15:
                        buckets[1] += qty
                    elif days <= 30:
                        buckets[2] += qty
                    elif days <= 60:
                        buckets[3] += qty
                    else:
                        buckets[4] += qty

            stock_metrics = {
                "total_stock_value": float(round(stock_val, 2)),
                "total_active_units": active_units,
                "healthy_units": healthy_units,
                "expiring_30_count": exp30,
                "expiring_7_count": exp7,
                "expiry_buckets": buckets,
            }

            total_dispensed_all = int(
                rdb.query(func.coalesce(func.sum(SalesRecord.quantity), 0))
                .filter(
                    *sales_filters,
                    SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES),
                )
                .scalar()
                or 0
            )
            top_med_rows = (
                rdb.query(
                    Medicine.id,
                    Medicine.name,
                    func.coalesce(func.sum(SalesRecord.quantity), 0).label("total_units"),
                )
                .join(
                    Medicine,
                    (SalesRecord.medicine_id == Medicine.id)
                    & (Medicine.organization_id == org_id),
                )
                .filter(
                    *sales_filters,
                    SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES),
                )
                .group_by(Medicine.id, Medicine.name)
                .order_by(func.sum(SalesRecord.quantity).desc(), Medicine.name.asc())
                .limit(5)
                .all()
            )
            top_medicines = _format_top_medicines(
                [
                    {"medicine_id": m_id, "medicine_name": m_name, "total_units": total_u}
                    for m_id, m_name, total_u in top_med_rows
                ],
                total_dispensed_all,
            )

            daily_orm_rows = (
                rdb.query(
                    SalesRecord.record_date,
                    func.coalesce(
                        func.sum(
                            case(
                                (SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES), SalesRecord.quantity),
                                else_=0,
                            )
                        ),
                        0,
                    ),
                    func.coalesce(
                        func.sum(
                            case(
                                (SalesRecord.record_type == "adjustment_writeoff", SalesRecord.quantity),
                                else_=0,
                            )
                        ),
                        0,
                    ),
                )
                .filter(
                    *sales_filters,
                    SalesRecord.record_date >= since_90d,
                    SalesRecord.record_date <= today,
                )
                .group_by(SalesRecord.record_date)
                .order_by(SalesRecord.record_date.asc())
                .all()
            )
            daily_movement_90d = _build_daily_movement_90d(
                today,
                [(r_date.isoformat(), int(disp or 0), int(wo or 0)) for r_date, disp, wo in daily_orm_rows],
            )

    return {
        "status": "success",
        "data": {
            "medicine_count": medicine_count,
            "batch_count": batch_count,
            "resolved_alerts_count": resolved_alerts_count,
            "risk_summary": {
                "counts": counts,
                "breakdown": breakdown,
                "total_alerts": sum(counts.values()),
                "total_urgent_units_at_risk": float(round(total_urgent_units, 2)),
                "total_estimated_value_at_risk_inr": float(round(total_value_at_risk, 2)),
                "total_actionable_value_at_risk_inr": float(round(total_actionable_value, 2)),
                "total_urgent_value_at_risk_inr": float(round(total_urgent_value, 2)),
                "currency": "INR",
            },
            "top_alerts": top_alerts,
            "stock_metrics": stock_metrics,
            "top_medicines": top_medicines,
            "daily_movement_90d": daily_movement_90d,
        },
    }


@dashboard_bp.route("/dashboard/summary", methods=["GET"])
def get_dashboard_summary():
    ctx, err_resp = get_authorized_context(required_permission="risk.view")
    if err_resp is not None or ctx is None:
        return err_resp

    org_id = ctx.organization.id
    store_id = ctx.store.id if ctx.store else None
    cache_key = dashboard_cache_key(org_id, store_id)
    app_obj = current_app._get_current_object()

    response_payload = read_cache.swr_fetch(
        cache_key,
        lambda: fetch_dashboard_summary_payload(org_id, store_id),
        fresh_ttl=60.0,
        stale_ttl=600.0,
        app=app_obj,
    )
    return jsonify(response_payload), 200
