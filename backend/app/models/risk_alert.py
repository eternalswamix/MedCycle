import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, text
from app.extensions import db


class RiskAlert(db.Model):
    __tablename__ = "risk_alerts"

    __table_args__ = (
        CheckConstraint(
            "risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'EXPIRED', 'QUARANTINE')",
            name="check_risk_level"
        ),
    )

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
        nullable=False
    )

    batch_id = db.Column(
        db.Uuid,
        db.ForeignKey("inventory_batches.id", ondelete="CASCADE"),
        nullable=False,
        unique=True
    )

    days_to_expiry = db.Column(db.Integer, nullable=False)
    avg_daily_demand = db.Column(Numeric(10, 2), nullable=False, server_default=text("0"))
    expected_usage_before_expiry = db.Column(Numeric(10, 2), nullable=False, server_default=text("0"))
    estimated_remaining_stock = db.Column(Numeric(10, 2), nullable=False, server_default=text("0"))
    waste_ratio = db.Column(Numeric(5, 4), nullable=False, server_default=text("0"))
    estimated_value_at_risk = db.Column(Numeric(12, 2), nullable=False, server_default=text("0"))
    risk_level = db.Column(db.String(20), nullable=False)
    recommendation = db.Column(db.Text, nullable=False)
    is_resolved = db.Column(db.Boolean, server_default=text("FALSE"))
    evaluated_at = db.Column(db.DateTime(timezone=True), server_default=text("NOW()"))
