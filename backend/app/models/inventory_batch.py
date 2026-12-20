import uuid

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Numeric,
    UniqueConstraint,
    text
)
from app.extensions import db


class InventoryBatch(db.Model):
    __tablename__ = "inventory_batches"

    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "store_id",
            "medicine_id",
            "batch_number",
            name="uq_inventory_batch_store"
        ),
        CheckConstraint(
            "quantity_received > 0",
            name="check_quantity_received"
        ),
        CheckConstraint(
            "quantity_remaining >= 0",
            name="check_quantity_remaining"
        ),
        CheckConstraint(
            "unit_cost IS NULL OR unit_cost >= 0",
            name="check_batch_unit_cost"
        ),
        CheckConstraint(
            "manufacture_date IS NULL OR manufacture_date < expiry_date",
            name="check_batch_dates"
        ),
        CheckConstraint(
            "status IN ('active', 'depleted', 'expired', 'recalled', "
            "'improperly_stored', 'quarantined')",
            name="check_batch_status"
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
        nullable=False,
        index=True
    )

    batch_number = db.Column(db.String(80), nullable=False)
    quantity_received = db.Column(db.Integer, nullable=False)
    quantity_remaining = db.Column(db.Integer, nullable=False)

    manufacture_date = db.Column(db.Date)
    expiry_date = db.Column(db.Date, nullable=False, index=True)

    supplier_name = db.Column(db.String(120))
    unit_cost = db.Column(Numeric(10, 2))

    status = db.Column(
        db.String(30),
        nullable=False,
        server_default=text("'active'")
    )

    received_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )

    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )
