import uuid

from sqlalchemy import CheckConstraint, ForeignKey, text
from app.extensions import db


class SalesRecord(db.Model):
    __tablename__ = "sales_records"

    __table_args__ = (
        CheckConstraint(
            "record_type IN ('pharmacy_sale', 'hospital_ward_usage', "
            "'adjustment_writeoff')",
            name="check_sales_record_type"
        ),
        CheckConstraint(
            "quantity > 0",
            name="check_sales_quantity"
        ),
        CheckConstraint(
            "record_type != 'adjustment_writeoff' OR notes IS NOT NULL",
            name="check_writeoff_notes"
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

    batch_id = db.Column(
        db.Uuid,
        db.ForeignKey("inventory_batches.id", ondelete="SET NULL"),
        nullable=True
    )

    record_type = db.Column(db.String(30), nullable=False)
    department_or_channel = db.Column(db.String(80))
    quantity = db.Column(db.Integer, nullable=False)
    record_date = db.Column(db.Date, nullable=False, index=True)
    notes = db.Column(db.Text)

    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )
