"""Demand Forecasting Engine for MediCycle AI."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import math
import re
from typing import Any
import uuid

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sqlalchemy import func

from app.extensions import db
from app.models import Forecast, InventoryBatch, Medicine, SalesRecord

DEFAULT_HORIZON_DAYS = 30
DEFAULT_WINDOW_DAYS = 14
OVERSTOCK_HORIZON_DAYS = 30
SAFETY_Z_SCORE = 1.65
OVERSTOCK_MULTIPLIER = 1.5
CONSUMPTION_RECORD_TYPES = ("pharmacy_sale", "hospital_ward_usage")
MIN_EVAL_HOLDOUT_DAYS = 7
MAX_EVAL_HOLDOUT_DAYS = 14
RIDGE_LAG_DAYS = 7
CHART_HISTORY_DAYS = 60

FORECAST_DISCLAIMER = (
    "Statistical estimate only based on historical consumption records. "
    "Not a clinical or dispensing instruction, and not a guarantee of future "
    "demand. Always apply professional pharmacy or inventory judgement before "
    "placing orders."
)

TWO_DP = Decimal("0.01")
FOUR_DP = Decimal("0.0001")


def _quantize_2(value: float | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _quantize_4(value: float | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def _round_2(value: float) -> float:
    return float(_quantize_2(value))


def _as_uuid(value: uuid.UUID | str) -> uuid.UUID:
    if isinstance(value, uuid.UUID):
        return value
    return uuid.UUID(str(value))


def _parse_window_from_model_name(model_name: str | None) -> int:
    if not model_name:
        return DEFAULT_WINDOW_DAYS
    match = re.match(r"^(\d+)_day_moving_average$", model_name.strip())
    if match:
        return max(1, int(match.group(1)))
    return DEFAULT_WINDOW_DAYS


def _resolve_medicine(
    organization_id: uuid.UUID,
    medicine_id: uuid.UUID | str,
    medicine: Medicine | None = None,
    session=None,
) -> Medicine:
    med_uuid = _as_uuid(medicine_id)
    resolved = medicine
    s = session or db.session
    if resolved is None:
        resolved = (
            s.query(Medicine)
            .filter(
                Medicine.id == med_uuid,
                Medicine.organization_id == organization_id,
            )
            .first()
        )
    if resolved is None or _as_uuid(resolved.organization_id) != organization_id:
        raise ValueError("Medicine not found for the active organization")
    return resolved


def get_current_active_stock(
    organization_id: uuid.UUID | str,
    medicine_id: uuid.UUID | str,
    store_id: uuid.UUID | str | None = None,
    session=None,
) -> int:
    """Sum remaining units across active batches for an organization/store and medicine."""
    org_uuid = _as_uuid(organization_id)
    med_uuid = _as_uuid(medicine_id)
    store_uuid = _as_uuid(store_id) if store_id is not None else None
    s = session or db.session

    query = (
        s.query(func.coalesce(func.sum(InventoryBatch.quantity_remaining), 0))
        .filter(
            InventoryBatch.organization_id == org_uuid,
            InventoryBatch.medicine_id == med_uuid,
            InventoryBatch.status == "active",
        )
    )
    if store_uuid is not None:
        query = query.filter(InventoryBatch.store_id == store_uuid)

    total = query.scalar()
    return max(0, int(total or 0))


def _rows_to_daily_series(rows, as_of_date: date | None = None) -> pd.Series:
    if not rows:
        return pd.Series(dtype="float64")

    df = pd.DataFrame(
        [(record_date, float(total_qty)) for record_date, total_qty in rows],
        columns=["record_date", "quantity"],
    )
    df["record_date"] = pd.to_datetime(df["record_date"])
    grouped = df.groupby("record_date")["quantity"].sum().sort_index()

    min_date = grouped.index.min().date()
    max_record_date = grouped.index.max().date()
    reference_today = as_of_date or date.today()

    if as_of_date is not None:
        end_date = max(as_of_date, max_record_date)
    elif (reference_today - max_record_date).days <= 1:
        end_date = max_record_date
    else:
        end_date = reference_today

    full_calendar = pd.date_range(start=min_date, end=end_date, freq="D")
    return grouped.reindex(full_calendar, fill_value=0.0).astype("float64")


def build_daily_demand_series(
    organization_id: uuid.UUID | str,
    medicine_id: uuid.UUID | str,
    as_of_date: date | None = None,
    store_id: uuid.UUID | str | None = None,
    session=None,
) -> pd.Series:
    """Aggregate daily consumption and zero-fill missing calendar days.

    Includes ``pharmacy_sale`` and ``hospital_ward_usage`` records while
    excluding ``adjustment_writeoff``. Never fabricates records when no
    historical consumption exists.
    """
    org_uuid = _as_uuid(organization_id)
    med_uuid = _as_uuid(medicine_id)
    store_uuid = _as_uuid(store_id) if store_id is not None else None
    s = session or db.session

    query = (
        s.query(
            SalesRecord.record_date,
            func.coalesce(func.sum(SalesRecord.quantity), 0),
        )
        .filter(
            SalesRecord.organization_id == org_uuid,
            SalesRecord.medicine_id == med_uuid,
            SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES),
        )
    )
    if store_uuid is not None:
        query = query.filter(SalesRecord.store_id == store_uuid)
    if as_of_date is not None:
        query = query.filter(SalesRecord.record_date <= as_of_date)

    rows = (
        query.group_by(SalesRecord.record_date)
        .order_by(SalesRecord.record_date.asc())
        .all()
    )
    return _rows_to_daily_series(rows, as_of_date=as_of_date)


def _evaluate_holdout(
    daily_series: pd.Series,
    window_days: int,
) -> dict[str, Any] | None:
    """Compare moving average vs 7-day MA and Ridge regression on a valid holdout."""
    min_train_days = max(DEFAULT_WINDOW_DAYS, window_days, RIDGE_LAG_DAYS + 7)
    if len(daily_series) < min_train_days + MIN_EVAL_HOLDOUT_DAYS:
        return None

    available_holdout = len(daily_series) - min_train_days
    holdout_days = min(
        MAX_EVAL_HOLDOUT_DAYS,
        max(MIN_EVAL_HOLDOUT_DAYS, min(available_holdout, len(daily_series) // 4)),
    )
    split_idx = len(daily_series) - holdout_days
    values = daily_series.to_numpy(dtype=float)
    actuals = values[split_idx:]

    primary_preds: list[float] = []
    ma7_preds: list[float] = []
    for idx in range(split_idx, len(values)):
        primary_preds.append(float(np.mean(values[idx - window_days : idx])))
        ma7_preds.append(float(np.mean(values[idx - 7 : idx])))

    # Build supervised lag features strictly from the training split.
    x_train: list[np.ndarray] = []
    y_train: list[float] = []
    for idx in range(RIDGE_LAG_DAYS, split_idx):
        x_train.append(values[idx - RIDGE_LAG_DAYS : idx][::-1])
        y_train.append(float(values[idx]))

    ridge = Ridge(alpha=1.0)
    ridge.fit(np.asarray(x_train, dtype=float), np.asarray(y_train, dtype=float))

    x_test = np.asarray(
        [values[idx - RIDGE_LAG_DAYS : idx][::-1] for idx in range(split_idx, len(values))],
        dtype=float,
    )
    ridge_preds = np.clip(ridge.predict(x_test), 0.0, None)

    def _metrics(preds: np.ndarray | list[float]) -> dict[str, float]:
        mae_val = float(mean_absolute_error(actuals, preds))
        rmse_val = float(np.sqrt(mean_squared_error(actuals, preds)))
        return {
            "mae": float(_quantize_4(mae_val)),
            "rmse": float(_quantize_4(rmse_val)),
        }

    primary_model_name = f"{window_days}_day_moving_average"
    primary_metrics = _metrics(primary_preds)
    ma7_metrics = _metrics(ma7_preds)
    ridge_metrics = _metrics(ridge_preds)

    return {
        "holdout_days": holdout_days,
        "primary_model": primary_model_name,
        "mae": primary_metrics["mae"],
        "rmse": primary_metrics["rmse"],
        "benchmarks": {
            primary_model_name: primary_metrics,
            "7_day_moving_average": ma7_metrics,
            "ridge_regression": ridge_metrics,
        },
    }


def _build_chart_series(
    daily_series: pd.Series,
    horizon_days: int,
    predicted_daily_demand: float,
    as_of_date: date | None = None,
) -> list[dict[str, Any]]:
    """Build combined historical actuals and future forecast points for charting."""
    series: list[dict[str, Any]] = []

    if not daily_series.empty:
        recent_history = daily_series.tail(CHART_HISTORY_DAYS)
        for timestamp, quantity in recent_history.items():
            series.append({
                "date": timestamp.date().isoformat(),
                "actual_demand": _round_2(float(quantity)),
                "predicted_demand": None,
                "type": "historical",
            })
        forecast_start = recent_history.index.max().date() + timedelta(days=1)
    else:
        forecast_start = (as_of_date or date.today()) + timedelta(days=1)

    if not daily_series.empty:
        rounded_daily = _round_2(predicted_daily_demand)
        for offset in range(horizon_days):
            forecast_date = forecast_start + timedelta(days=offset)
            series.append({
                "date": forecast_date.isoformat(),
                "actual_demand": None,
                "predicted_demand": rounded_daily,
                "type": "forecast",
            })

    return series


def _calculate_suggested_order_quantity(
    current_active_stock: int,
    reorder_point: float,
    recommended_stock_target: float,
) -> float:
    """Suggest an order quantity only when stock is at or below the reorder point."""
    if current_active_stock <= reorder_point:
        return _round_2(
            max(0.0, recommended_stock_target - float(current_active_stock))
        )
    return 0.0


def _build_recommendation(
    has_history: bool,
    history_days: int,
    window_days: int,
    is_overstocked: bool,
    current_active_stock: int,
    reorder_point: float,
    recommended_stock_target: float,
    suggested_order_quantity: float,
    unit_type: str,
) -> str:
    """Create non-clinical inventory planning guidance from forecast metrics."""
    if not has_history:
        return (
            "Insufficient historical usage data to generate a demand forecast. "
            "Continue recording sales or ward usage before relying on automated "
            "reorder targets."
        )

    history_note = ""
    if history_days < window_days:
        history_note = (
            f" Note: Only {history_days} day(s) of usage history are available "
            f"(less than the {window_days}-day moving average window)."
        )

    if is_overstocked:
        return (
            "Estimated active stock exceeds the overstock threshold "
            "(1.5x predicted 30-day demand). Pause non-essential reorders and "
            "monitor inventory turnover." + history_note
        )

    if suggested_order_quantity > 0 and current_active_stock <= reorder_point:
        return (
            f"Estimated active stock ({current_active_stock} {unit_type}) is at "
            f"or below the reorder point ({reorder_point}). Consider reviewing "
            f"procurement for approximately {suggested_order_quantity} "
            f"{unit_type} to reach the recommended stock target." + history_note
        )

    if current_active_stock < recommended_stock_target:
        return (
            f"Estimated active stock ({current_active_stock} {unit_type}) is "
            f"above the reorder point ({reorder_point}) but below the "
            f"recommended target ({recommended_stock_target} {unit_type}) for "
            f"the forecast horizon. No immediate order is required; plan "
            f"replenishment as stock approaches the reorder point." + history_note
        )

    return (
        "Estimated active stock is sufficient to cover the recommended stock "
        "target for the selected forecast horizon. No immediate reorder is "
        "suggested." + history_note
    )


def _format_forecast_payload(
    medicine: Medicine,
    model_name: str,
    horizon_days: int,
    window_days: int,
    current_active_stock: int,
    predicted_daily_demand: float,
    predicted_total_demand: float,
    safety_stock: float,
    reorder_point: float,
    recommended_stock_target: float,
    suggested_order_quantity: float,
    overstock_threshold: float,
    is_overstocked: bool,
    evaluation: dict[str, Any] | None,
    chart_series: list[dict[str, Any]],
    recommendation: str,
    disclaimer: str,
    has_sufficient_history: bool,
    history_days: int,
    forecast_id: uuid.UUID | None = None,
    generated_at: datetime | None = None,
    store_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    return {
        "id": str(forecast_id) if forecast_id else None,
        "organization_id": str(medicine.organization_id),
        "store_id": str(store_id) if store_id else (str(medicine.store_id) if medicine.store_id else None),
        "medicine_id": str(medicine.id),
        "medicine_name": medicine.name,
        "unit_type": medicine.unit_type,
        "model_name": model_name,
        "horizon_days": horizon_days,
        "window_days": window_days,
        "current_active_stock": current_active_stock,
        "predicted_daily_demand": predicted_daily_demand,
        "predicted_total_demand": predicted_total_demand,
        "safety_stock": safety_stock,
        "reorder_point": reorder_point,
        "recommended_stock_target": recommended_stock_target,
        "suggested_order_quantity": suggested_order_quantity,
        "overstock_threshold": overstock_threshold,
        "is_overstocked": is_overstocked,
        "has_sufficient_history": has_sufficient_history,
        "history_days": history_days,
        "evaluation": evaluation,
        "chart_series": chart_series,
        "recommendation": recommendation,
        "disclaimer": disclaimer,
        "generated_at": generated_at.isoformat() if generated_at else None,
    }


def generate_forecast(
    organization_id: uuid.UUID | str,
    medicine_id: uuid.UUID | str,
    horizon_days: int = DEFAULT_HORIZON_DAYS,
    window_days: int = DEFAULT_WINDOW_DAYS,
    medicine: Medicine | None = None,
    as_of_date: date | None = None,
    persist: bool = True,
    commit: bool = False,
    store_id: uuid.UUID | str | None = None,
    preloaded_daily_series: pd.Series | None = None,
    preloaded_active_stock: int | None = None,
    flush_on_persist: bool = True,
) -> dict[str, Any]:
    """Generate and optionally persist a demand forecast for one medicine."""
    org_uuid = _as_uuid(organization_id)
    resolved_medicine = _resolve_medicine(org_uuid, medicine_id, medicine=medicine)
    resolved_store_uuid = (
        _as_uuid(store_id)
        if store_id is not None
        else resolved_medicine.store_id
    )

    daily_series = (
        preloaded_daily_series
        if preloaded_daily_series is not None
        else build_daily_demand_series(
            organization_id=org_uuid,
            medicine_id=resolved_medicine.id,
            as_of_date=as_of_date,
            store_id=resolved_store_uuid,
        )
    )
    current_active_stock = (
        preloaded_active_stock
        if preloaded_active_stock is not None
        else get_current_active_stock(
            org_uuid, resolved_medicine.id, store_id=resolved_store_uuid
        )
    )
    lead_time_days = max(1, int(resolved_medicine.reorder_lead_time_days or 7))

    history_days = int(len(daily_series))
    has_history = history_days > 0
    has_sufficient_history = history_days >= window_days

    if has_history:
        window_slice = daily_series.tail(window_days)
        raw_daily = float(window_slice.mean())
        std_dev = float(np.std(window_slice.to_numpy(dtype=float), ddof=0))
    else:
        raw_daily = 0.0
        std_dev = 0.0

    predicted_daily_dec = _quantize_2(raw_daily)
    predicted_total_dec = _quantize_2(raw_daily * horizon_days)
    safety_stock_dec = _quantize_2(
        SAFETY_Z_SCORE * std_dev * math.sqrt(lead_time_days)
    )
    reorder_point_dec = _quantize_2(
        (raw_daily * lead_time_days) + float(safety_stock_dec)
    )
    recommended_target_dec = _quantize_2(
        float(predicted_total_dec) + float(safety_stock_dec)
    )
    predicted_30_day = raw_daily * OVERSTOCK_HORIZON_DAYS
    overstock_threshold_dec = _quantize_2(OVERSTOCK_MULTIPLIER * predicted_30_day)

    is_overstocked = bool(
        has_history and current_active_stock > float(overstock_threshold_dec)
    )
    suggested_order_qty = _calculate_suggested_order_quantity(
        current_active_stock=current_active_stock,
        reorder_point=float(reorder_point_dec),
        recommended_stock_target=float(recommended_target_dec),
    )

    evaluation = (
        _evaluate_holdout(daily_series, window_days) if has_history else None
    )
    mae_dec = (
        _quantize_4(evaluation["mae"]) if evaluation is not None else None
    )
    rmse_dec = (
        _quantize_4(evaluation["rmse"]) if evaluation is not None else None
    )

    model_name = f"{window_days}_day_moving_average"
    generated_at = datetime.now(timezone.utc)
    forecast_id: uuid.UUID | None = None

    if persist:
        forecast = Forecast(
            id=uuid.uuid4(),
            organization_id=org_uuid,
            store_id=resolved_store_uuid,
            medicine_id=resolved_medicine.id,
            model_name=model_name,
            horizon_days=horizon_days,
            predicted_daily_demand=predicted_daily_dec,
            predicted_total_demand=predicted_total_dec,
            safety_stock=safety_stock_dec,
            reorder_point=reorder_point_dec,
            recommended_stock_target=recommended_target_dec,
            overstock_threshold=overstock_threshold_dec,
            is_overstocked=is_overstocked,
            mae_score=mae_dec,
            rmse_score=rmse_dec,
            disclaimer=FORECAST_DISCLAIMER,
            generated_at=generated_at,
        )
        db.session.add(forecast)
        if commit:
            db.session.commit()
        elif flush_on_persist:
            db.session.flush()
        forecast_id = forecast.id

    chart_series = _build_chart_series(
        daily_series=daily_series,
        horizon_days=horizon_days,
        predicted_daily_demand=float(predicted_daily_dec),
        as_of_date=as_of_date,
    )
    recommendation = _build_recommendation(
        has_history=has_history,
        history_days=history_days,
        window_days=window_days,
        is_overstocked=is_overstocked,
        current_active_stock=current_active_stock,
        reorder_point=float(reorder_point_dec),
        recommended_stock_target=float(recommended_target_dec),
        suggested_order_quantity=suggested_order_qty,
        unit_type=resolved_medicine.unit_type,
    )

    return _format_forecast_payload(
        medicine=resolved_medicine,
        model_name=model_name,
        horizon_days=horizon_days,
        window_days=window_days,
        current_active_stock=current_active_stock,
        predicted_daily_demand=float(predicted_daily_dec),
        predicted_total_demand=float(predicted_total_dec),
        safety_stock=float(safety_stock_dec),
        reorder_point=float(reorder_point_dec),
        recommended_stock_target=float(recommended_target_dec),
        suggested_order_quantity=suggested_order_qty,
        overstock_threshold=float(overstock_threshold_dec),
        is_overstocked=is_overstocked,
        evaluation=evaluation,
        chart_series=chart_series,
        recommendation=recommendation,
        disclaimer=FORECAST_DISCLAIMER,
        has_sufficient_history=has_sufficient_history,
        history_days=history_days,
        forecast_id=forecast_id,
        generated_at=generated_at,
        store_id=resolved_store_uuid,
    )


def generate_organization_forecasts(
    organization_id: uuid.UUID | str,
    horizon_days: int = DEFAULT_HORIZON_DAYS,
    window_days: int = DEFAULT_WINDOW_DAYS,
    as_of_date: date | None = None,
    commit: bool = True,
    store_id: uuid.UUID | str | None = None,
) -> list[dict[str, Any]]:
    """Generate and persist forecasts for every medicine in an organization (and optional store)."""
    org_uuid = _as_uuid(organization_id)
    store_uuid = _as_uuid(store_id) if store_id is not None else None
    med_query = db.session.query(Medicine).filter(Medicine.organization_id == org_uuid)
    if store_uuid is not None:
        med_query = med_query.filter(Medicine.store_id == store_uuid)
    medicines = med_query.order_by(Medicine.name.asc()).all()
    if not medicines:
        return []

    stock_query = (
        db.session.query(
            InventoryBatch.medicine_id,
            InventoryBatch.store_id,
            func.coalesce(func.sum(InventoryBatch.quantity_remaining), 0),
        )
        .filter(
            InventoryBatch.organization_id == org_uuid,
            InventoryBatch.status == "active",
        )
    )
    if store_uuid is not None:
        stock_query = stock_query.filter(InventoryBatch.store_id == store_uuid)
    stock_rows = stock_query.group_by(InventoryBatch.medicine_id, InventoryBatch.store_id).all()

    stock_by_med_store: dict[tuple[uuid.UUID, uuid.UUID | None], int] = {}
    stock_by_med_total: dict[uuid.UUID, int] = {}
    for m_id, s_id, qty in stock_rows:
        q = max(0, int(qty or 0))
        stock_by_med_store[(m_id, s_id)] = stock_by_med_store.get((m_id, s_id), 0) + q
        stock_by_med_total[m_id] = stock_by_med_total.get(m_id, 0) + q

    sales_query = (
        db.session.query(
            SalesRecord.medicine_id,
            SalesRecord.store_id,
            SalesRecord.record_date,
            func.coalesce(func.sum(SalesRecord.quantity), 0),
        )
        .filter(
            SalesRecord.organization_id == org_uuid,
            SalesRecord.record_type.in_(CONSUMPTION_RECORD_TYPES),
        )
    )
    if store_uuid is not None:
        sales_query = sales_query.filter(SalesRecord.store_id == store_uuid)
    if as_of_date is not None:
        sales_query = sales_query.filter(SalesRecord.record_date <= as_of_date)
    sales_rows = (
        sales_query.group_by(
            SalesRecord.medicine_id, SalesRecord.store_id, SalesRecord.record_date
        )
        .order_by(SalesRecord.record_date.asc())
        .all()
    )

    sales_by_med_store: dict[tuple[uuid.UUID, uuid.UUID | None], list[tuple[date, int]]] = {}
    sales_by_med_total: dict[uuid.UUID, dict[date, int]] = {}
    for m_id, s_id, r_date, qty in sales_rows:
        q = int(qty or 0)
        sales_by_med_store.setdefault((m_id, s_id), []).append((r_date, q))
        med_dates = sales_by_med_total.setdefault(m_id, {})
        med_dates[r_date] = med_dates.get(r_date, 0) + q

    results: list[dict[str, Any]] = []
    for medicine in medicines:
        eff_store = store_uuid if store_uuid is not None else medicine.store_id
        if eff_store is not None:
            med_stock = stock_by_med_store.get((medicine.id, eff_store), 0)
            med_sales_rows = sales_by_med_store.get((medicine.id, eff_store), [])
        else:
            med_stock = stock_by_med_total.get(medicine.id, 0)
            med_sales_rows = sorted(sales_by_med_total.get(medicine.id, {}).items())

        series = _rows_to_daily_series(med_sales_rows, as_of_date=as_of_date)
        results.append(
            generate_forecast(
                organization_id=org_uuid,
                medicine_id=medicine.id,
                horizon_days=horizon_days,
                window_days=window_days,
                medicine=medicine,
                as_of_date=as_of_date,
                persist=True,
                commit=False,
                store_id=store_uuid,
                preloaded_daily_series=series,
                preloaded_active_stock=med_stock,
                flush_on_persist=False,
            )
        )

    if commit:
        db.session.commit()
    else:
        db.session.flush()

    return results


def get_latest_forecast(
    organization_id: uuid.UUID | str,
    medicine_id: uuid.UUID | str,
    as_of_date: date | None = None,
    store_id: uuid.UUID | str | None = None,
    medicine: Medicine | None = None,
    session=None,
) -> dict[str, Any] | None:
    """Fetch the latest persisted forecast for an organization's medicine."""
    s = session or db.session
    org_uuid = _as_uuid(organization_id)
    resolved_medicine = _resolve_medicine(org_uuid, medicine_id, medicine=medicine, session=s)
    store_uuid = (
        _as_uuid(store_id)
        if store_id is not None
        else resolved_medicine.store_id
    )

    forecast_query = (
        s.query(Forecast)
        .filter(
            Forecast.organization_id == org_uuid,
            Forecast.medicine_id == resolved_medicine.id,
        )
    )
    if store_uuid is not None:
        forecast_query = forecast_query.filter(Forecast.store_id == store_uuid)

    forecast = forecast_query.order_by(
        Forecast.generated_at.desc(), Forecast.id.desc()
    ).first()
    if forecast is None:
        return None

    window_days = _parse_window_from_model_name(forecast.model_name)
    daily_series = build_daily_demand_series(
        organization_id=org_uuid,
        medicine_id=resolved_medicine.id,
        as_of_date=as_of_date,
        store_id=store_uuid,
        session=s,
    )
    history_days = int(len(daily_series))
    has_history = history_days > 0
    has_sufficient_history = history_days >= window_days

    current_active_stock = get_current_active_stock(
        org_uuid, resolved_medicine.id, store_id=store_uuid, session=s
    )
    predicted_daily = float(forecast.predicted_daily_demand)
    predicted_total = float(forecast.predicted_total_demand)
    safety_stock = float(forecast.safety_stock)
    reorder_point = float(forecast.reorder_point)
    recommended_target = float(forecast.recommended_stock_target)
    overstock_threshold = float(forecast.overstock_threshold)
    is_overstocked = bool(
        has_history and current_active_stock > overstock_threshold
    )
    suggested_order_qty = _calculate_suggested_order_quantity(
        current_active_stock=current_active_stock,
        reorder_point=reorder_point,
        recommended_stock_target=recommended_target,
    )

    evaluation = (
        _evaluate_holdout(daily_series, window_days) if has_history else None
    )
    if evaluation is None and forecast.mae_score is not None and forecast.rmse_score is not None:
        evaluation = {
            "primary_model": forecast.model_name,
            "mae": float(forecast.mae_score),
            "rmse": float(forecast.rmse_score),
        }

    chart_series = _build_chart_series(
        daily_series=daily_series,
        horizon_days=forecast.horizon_days,
        predicted_daily_demand=predicted_daily,
        as_of_date=as_of_date,
    )
    recommendation = _build_recommendation(
        has_history=has_history,
        history_days=history_days,
        window_days=window_days,
        is_overstocked=is_overstocked,
        current_active_stock=current_active_stock,
        reorder_point=reorder_point,
        recommended_stock_target=recommended_target,
        suggested_order_quantity=suggested_order_qty,
        unit_type=resolved_medicine.unit_type,
    )

    return _format_forecast_payload(
        medicine=resolved_medicine,
        model_name=forecast.model_name,
        horizon_days=forecast.horizon_days,
        window_days=window_days,
        current_active_stock=current_active_stock,
        predicted_daily_demand=predicted_daily,
        predicted_total_demand=predicted_total,
        safety_stock=safety_stock,
        reorder_point=reorder_point,
        recommended_stock_target=recommended_target,
        suggested_order_quantity=suggested_order_qty,
        overstock_threshold=overstock_threshold,
        is_overstocked=is_overstocked,
        evaluation=evaluation,
        chart_series=chart_series,
        recommendation=recommendation,
        disclaimer=forecast.disclaimer,
        has_sufficient_history=has_sufficient_history,
        history_days=history_days,
        forecast_id=forecast.id,
        generated_at=forecast.generated_at,
        store_id=forecast.store_id,
    )
