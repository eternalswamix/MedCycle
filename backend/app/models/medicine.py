import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, text
from app.extensions import db


class Medicine(db.Model):
    __tablename__ = "medicines"

    __table_args__ = (
        CheckConstraint("unit_cost >= 0", name="check_medicine_unit_cost"),
        CheckConstraint(
            "reorder_lead_time_days >= 1",
            name="check_reorder_lead_time"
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

    name = db.Column(db.String(150), nullable=False)
    generic_name = db.Column(db.String(150))
    dosage_form = db.Column(db.String(50), nullable=False)
    strength = db.Column(db.String(50))

    unit_type = db.Column(
        db.String(30),
        nullable=False,
        server_default=text("'tablet'")
    )

    category = db.Column(db.String(60))

    storage_condition = db.Column(
        db.String(60),
        server_default=text("'room_temp'")
    )

    unit_cost = db.Column(Numeric(10, 2), nullable=False)

    reorder_lead_time_days = db.Column(
        db.Integer,
        nullable=False,
        server_default=text("7")
    )

    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )

    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )

