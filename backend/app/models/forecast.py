import uuid

from sqlalchemy import ForeignKey, Numeric, text
from app.extensions import db


class Forecast(db.Model):
    __tablename__ = "forecasts"

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)

    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    store_id = db.Column(
        db.Uuid,
        db.ForeignKey("stores.id", ondelete="CASCADE"),
        nullable=True,
        index=True
    )

    medicine_id = db.Column(
        db.Uuid,
        db.ForeignKey("medicines.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    model_name = db.Column(
        db.String(50),
        nullable=False,
        server_default=text("'14_day_moving_average'")
    )

    horizon_days = db.Column(db.Integer, nullable=False, server_default=text("30"))
    predicted_daily_demand = db.Column(Numeric(10, 2), nullable=False)
    predicted_total_demand = db.Column(Numeric(10, 2), nullable=False)
    safety_stock = db.Column(Numeric(10, 2), nullable=False)
    reorder_point = db.Column(Numeric(10, 2), nullable=False)
    recommended_stock_target = db.Column(Numeric(10, 2), nullable=False)
    overstock_threshold = db.Column(Numeric(10, 2), nullable=False)
    is_overstocked = db.Column(db.Boolean, nullable=False, server_default=text("FALSE"))
    mae_score = db.Column(Numeric(10, 4))
    rmse_score = db.Column(Numeric(10, 4))
    disclaimer = db.Column(db.Text, nullable=False)
    generated_at = db.Column(db.DateTime(timezone=True), server_default=text("NOW()"))
