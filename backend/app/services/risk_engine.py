"""Deterministic Expiry Risk Engine for MediCycle AI."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
import uuid

from sqlalchemy import func

from app.extensions import db
from app.models import InventoryBatch, Medicine, RiskAlert, SalesRecord

LOOKBACK_DAYS = 30
CONSUMPTION_RECORD_TYPES = ("pharmacy_sale", "hospital_ward_usage")
UNSAFE_QUARANTINE_STATUSES = frozenset(
    {"recalled", "improperly_stored", "quarantined"}
)

# Cold-start thresholds explicitly documented in specification.
COLD_START_HIGH_DAYS = 30
COLD_START_MEDIUM_DAYS = 60

# Ambiguity note: No separate handbook markdown/PDF exists in this repository
# (docs/ contains only tables_create.sql). For active batches with positive
# historical demand and positive estimated waste, we conservatively apply the
# documented 30/60-day horizon windows plus a 0.50 waste-ratio threshold.
ACTIVE_HIGH_DAYS = 30
ACTIVE_MEDIUM_DAYS = 60
HIGH_WASTE_RATIO_THRESHOLD = Decimal("0.50")

TWO_DP = Decimal("0.01")
FOUR_DP = Decimal("0.0001")
ZERO_2DP = Decimal("0.00")
ZERO_4DP = Decimal("0.0000")
ONE_4DP = Decimal("1.0000")


def _quantize_2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _quantize_4(value: Decimal) -> Decimal:
    return value.quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def _as_uuid(value: uuid.UUID | str) -> uuid.UUID:
    if isinstance(value, uuid.UUID):
        return value
    return uuid.UUID(str(value))


def calculate_avg_daily_demand(
    organization_id: uuid.UUID | str,
    medicine_id: uuid.UUID | str,
    as_of_date: date | None = None,
) -> tuple[Decimal, bool]:
    """Calculate 30-day average daily demand for an organization and medicine.

    Includes ``pharmacy_sale`` and ``hospital_ward_usage`` records within the
    previous 30 calendar days and excludes ``adjustment_writeoff``.

    Returns:
        (avg_daily_demand, has_historical_movement)
    """
    org_id = _as_uuid(organization_id)
    med_id = _as_uuid(medicine_id)
    today = as_of_date or date.today()
    window_start = today - timedelta(days=LOOKBACK_DAYS - 1)

    total_consumption = (
        db.session.query(func.coalesce(func.sum(SalesRecord.quantity), 0))
        .filter(
            SalesRecord.organization_id == org_id,
            SalesRecord.medicine_id == med_id,
            SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES),
            SalesRecord.record_date >= window_start,
            SalesRecord.record_date <= today,
        )
        .scalar()
    )

    total_qty = int(total_consumption or 0)
    if total_qty <= 0:
        return ZERO_2DP, False

    avg_demand = _quantize_2(Decimal(total_qty) / Decimal(LOOKBACK_DAYS))
    return avg_demand, True


def _determine_safety_state(
    batch: InventoryBatch, days_to_expiry: int
) -> tuple[str, str] | None:
    """Evaluate highest-priority clinical safety rules before normal scoring."""
    if days_to_expiry < 0 or batch.status == "expired":
        return (
            "EXPIRED",
            "SAFETY ALERT - EXPIRED: Do not dispense, sell, use, or "
            "redistribute this batch. Immediately isolate the expired stock "
            "from active inventory and follow authorized pharmaceutical "
            "disposal or manufacturer-return procedures.",
        )

    if batch.status in UNSAFE_QUARANTINE_STATUSES:
        return (
            "QUARANTINE",
            f"SAFETY ALERT - QUARANTINE ({batch.status}): Do not dispense, "
            "sell, use, or redistribute this batch. Immediately isolate the "
            "unsafe stock from active inventory and follow authorized "
            "disposal or manufacturer-return procedures.",
        )

    return None


def _score_active_batch(
    batch: InventoryBatch,
    days_to_expiry: int,
    quantity_remaining: int,
    has_historical_movement: bool,
    estimated_remaining_stock: Decimal,
    waste_ratio: Decimal,
) -> tuple[str, str]:
    """Score non-expired, non-quarantined batches conservatively."""
    if quantity_remaining <= 0 or batch.status == "depleted":
        return (
            "LOW",
            "Batch is depleted with zero remaining stock at risk. "
            "No expiry intervention required.",
        )

    if not has_historical_movement:
        if days_to_expiry <= COLD_START_HIGH_DAYS:
            return (
                "HIGH",
                "HIGH RISK (Cold-start - no 30-day usage history): Batch "
                "expires within 30 days. Prioritize FEFO dispensing, verify "
                "clinical demand, or arrange authorized inter-department or "
                "partner redistribution before expiry.",
            )
        if days_to_expiry <= COLD_START_MEDIUM_DAYS:
            return (
                "MEDIUM",
                "MEDIUM RISK (Cold-start - no 30-day usage history): Batch "
                "expires within 60 days. Monitor utilization closely and "
                "enforce FEFO stock rotation.",
            )
        return (
            "LOW",
            "LOW RISK (Cold-start - no 30-day usage history): Batch has "
            "more than 60 days until expiry. Maintain standard FEFO rotation "
            "and continue tracking demand.",
        )

    if estimated_remaining_stock <= ZERO_2DP:
        return (
            "LOW",
            "LOW RISK: Projected demand is sufficient to consume remaining "
            "stock before expiry. Maintain standard FEFO rotation.",
        )

    if days_to_expiry <= ACTIVE_HIGH_DAYS:
        return (
            "HIGH",
            "HIGH RISK: Batch expires within 30 days with projected unused "
            "stock remaining. Prioritize immediate FEFO dispensing or "
            "authorized redistribution/return before expiry.",
        )

    if days_to_expiry <= ACTIVE_MEDIUM_DAYS:
        if waste_ratio >= HIGH_WASTE_RATIO_THRESHOLD:
            return (
                "HIGH",
                "HIGH RISK: Batch expires within 60 days with >=50% of "
                "remaining stock projected to expire unused. Prioritize FEFO "
                "dispensing, halt reorders, or initiate authorized "
                "redistribution.",
            )
        return (
            "MEDIUM",
            "MEDIUM RISK: Batch expires within 60 days with partial stock "
            "projected to remain unused. Enforce FEFO rotation and pause "
            "non-essential reorders.",
        )

    if waste_ratio >= HIGH_WASTE_RATIO_THRESHOLD:
        return (
            "MEDIUM",
            "MEDIUM RISK: Over 50% of remaining stock is projected to go "
            "unused before expiry. Reduce or pause reorders and monitor "
            "consumption velocity.",
        )

    return (
        "LOW",
        "LOW RISK: More than 60 days remain until expiry with moderate "
        "projected surplus. Continue FEFO rotation and review reorder sizing.",
    )


def _resolve_unit_cost(medicine: Medicine, batch: InventoryBatch) -> Decimal:
    """Resolve unit cost using batch -> medicine -> zero precedence."""
    raw_cost = (
        batch.unit_cost
        if batch.unit_cost is not None
        else medicine.unit_cost
    )

    if raw_cost is None:
        return ZERO_2DP

    cost = Decimal(str(raw_cost))
    return max(ZERO_2DP, _quantize_2(cost))


def evaluate_batch_risk(
    batch: InventoryBatch,
    organization_id: uuid.UUID | str | None = None,
    medicine: Medicine | None = None,
    as_of_date: date | None = None,
    persist: bool = True,
    commit: bool = False,
) -> dict[str, Any]:
    """Evaluate expiry risk for a batch and optionally upsert its RiskAlert.

    Args:
        batch: Target InventoryBatch instance.
        organization_id: Expected organization context; defaults to
            ``batch.organization_id``. Raises ValueError on cross-org mismatch.
        medicine: Optional pre-loaded Medicine instance belonging to the org.
        as_of_date: Optional reference date for deterministic evaluation.
        persist: Whether to upsert the RiskAlert record into ``db.session``.
        commit: Whether to commit ``db.session`` after persisting.

    Returns:
        Structured dictionary containing all calculated risk metrics.
    """
    org_id = (
        _as_uuid(organization_id)
        if organization_id is not None
        else _as_uuid(batch.organization_id)
    )

    if _as_uuid(batch.organization_id) != org_id:
        raise ValueError("Batch does not belong to the active organization")

    if medicine is None:
        medicine = (
            db.session.query(Medicine)
            .filter(
                Medicine.id == batch.medicine_id,
                Medicine.organization_id == org_id,
            )
            .first()
        )

    if medicine is None or _as_uuid(medicine.organization_id) != org_id:
        raise ValueError("Medicine does not belong to the active organization")

    today = as_of_date or date.today()
    days_to_expiry = (batch.expiry_date - today).days
    qty_remaining = max(0, int(batch.quantity_remaining or 0))

    avg_daily_demand, has_historical_movement = calculate_avg_daily_demand(
        organization_id=org_id,
        medicine_id=medicine.id,
        as_of_date=today,
    )

    safety = _determine_safety_state(batch, days_to_expiry)

    if safety is not None:
        risk_level, recommendation = safety
        # Unsafe batches must never be dispensed or consumed.
        expected_usage_before_expiry = ZERO_2DP
        estimated_remaining_stock = _quantize_2(Decimal(qty_remaining))
    else:
        expected_usage_before_expiry = _quantize_2(
            Decimal(max(0, days_to_expiry)) * avg_daily_demand
        )
        estimated_remaining_stock = max(
            ZERO_2DP,
            _quantize_2(Decimal(qty_remaining) - expected_usage_before_expiry),
        )

    if qty_remaining <= 0:
        waste_ratio = ZERO_4DP
    else:
        raw_waste = estimated_remaining_stock / Decimal(qty_remaining)
        waste_ratio = min(ONE_4DP, max(ZERO_4DP, _quantize_4(raw_waste)))

    unit_cost = _resolve_unit_cost(medicine, batch)
    estimated_value_at_risk = _quantize_2(estimated_remaining_stock * unit_cost)

    if safety is None:
        risk_level, recommendation = _score_active_batch(
            batch=batch,
            days_to_expiry=days_to_expiry,
            quantity_remaining=qty_remaining,
            has_historical_movement=has_historical_movement,
            estimated_remaining_stock=estimated_remaining_stock,
            waste_ratio=waste_ratio,
        )

    is_resolved = (
        batch.status == "depleted"
        and qty_remaining == 0
        and risk_level not in ("EXPIRED", "QUARANTINE")
    )
    evaluated_at = datetime.now(timezone.utc)

    alert_id: uuid.UUID | None = None
    if persist:
        alert = (
            db.session.query(RiskAlert)
            .filter(
                RiskAlert.batch_id == batch.id,
                RiskAlert.organization_id == org_id,
            )
            .first()
        )
        if alert is None:
            alert = RiskAlert(
                organization_id=org_id,
                medicine_id=medicine.id,
                batch_id=batch.id,
                days_to_expiry=days_to_expiry,
                avg_daily_demand=avg_daily_demand,
                expected_usage_before_expiry=expected_usage_before_expiry,
                estimated_remaining_stock=estimated_remaining_stock,
                waste_ratio=waste_ratio,
                estimated_value_at_risk=estimated_value_at_risk,
                risk_level=risk_level,
                recommendation=recommendation,
                is_resolved=is_resolved,
                evaluated_at=evaluated_at,
            )
            db.session.add(alert)
        else:
            alert.organization_id = org_id
            alert.medicine_id = medicine.id
            alert.days_to_expiry = days_to_expiry
            alert.avg_daily_demand = avg_daily_demand
            alert.expected_usage_before_expiry = expected_usage_before_expiry
            alert.estimated_remaining_stock = estimated_remaining_stock
            alert.waste_ratio = waste_ratio
            alert.estimated_value_at_risk = estimated_value_at_risk
            alert.risk_level = risk_level
            alert.recommendation = recommendation
            alert.is_resolved = is_resolved
            alert.evaluated_at = evaluated_at

        if commit:
            db.session.commit()
        else:
            db.session.flush()

        alert_id = alert.id

    return {
        "alert_id": str(alert_id) if alert_id else None,
        "organization_id": str(org_id),
        "medicine_id": str(medicine.id),
        "medicine_name": medicine.name,
        "batch_id": str(batch.id),
        "batch_number": batch.batch_number,
        "expiry_date": batch.expiry_date.isoformat(),
        "quantity_remaining": qty_remaining,
        "days_to_expiry": days_to_expiry,
        "avg_daily_demand": float(avg_daily_demand),
        "expected_usage_before_expiry": float(expected_usage_before_expiry),
        "estimated_remaining_stock": float(estimated_remaining_stock),
        "waste_ratio": float(waste_ratio),
        "estimated_value_at_risk": float(estimated_value_at_risk),
        "risk_level": risk_level,
        "recommendation": recommendation,
        "is_resolved": is_resolved,
        "evaluated_at": evaluated_at.isoformat(),
    }


def evaluate_organization_risks(
    organization_id: uuid.UUID | str,
    as_of_date: date | None = None,
    commit: bool = True,
) -> list[dict[str, Any]]:
    """Re-evaluate expiry risk for every batch belonging to an organization."""
    org_id = _as_uuid(organization_id)

    rows = (
        db.session.query(InventoryBatch, Medicine)
        .join(
            Medicine,
            (InventoryBatch.medicine_id == Medicine.id)
            & (Medicine.organization_id == org_id),
        )
        .filter(InventoryBatch.organization_id == org_id)
        .order_by(InventoryBatch.expiry_date.asc())
        .all()
    )

    results: list[dict[str, Any]] = []
    for batch, medicine in rows:
        results.append(
            evaluate_batch_risk(
                batch=batch,
                organization_id=org_id,
                medicine=medicine,
                as_of_date=as_of_date,
                persist=True,
                commit=False,
            )
        )

    if commit:
        db.session.commit()
    else:
        db.session.flush()

    return results
