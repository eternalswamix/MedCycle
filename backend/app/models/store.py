import uuid

from sqlalchemy import CheckConstraint, UniqueConstraint, text
from app.extensions import db


class Store(db.Model):
    __tablename__ = "stores"

    __table_args__ = (
        UniqueConstraint("organization_id", "name", name="uq_store_org_name"),
        CheckConstraint(
            "store_type IN ('retail_pharmacy', 'hospital_pharmacy', 'warehouse', 'clinic_dispensary')",
            name="check_store_type",
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name = db.Column(db.String(150), nullable=False)
    store_code = db.Column(db.String(40), nullable=True)
    store_type = db.Column(
        db.String(30),
        nullable=False,
        server_default=text("'retail_pharmacy'"),
    )
    phone = db.Column(db.String(30), nullable=True)
    email = db.Column(db.String(150), unique=True, index=True, nullable=True)
    address_line1 = db.Column(db.String(255), nullable=False, server_default=text("''"))
    address_line2 = db.Column(db.String(255), nullable=True)
    city = db.Column(db.String(100), nullable=False, server_default=text("''"))
    state = db.Column(db.String(100), nullable=False, server_default=text("''"))
    pin_code = db.Column(db.String(20), nullable=False, server_default=text("''"))
    gstin = db.Column(db.String(20), nullable=True)
    license_number = db.Column(db.String(80), nullable=True)
    is_primary = db.Column(
        db.Boolean,
        nullable=False,
        server_default=text("FALSE"),
    )
    is_active = db.Column(
        db.Boolean,
        nullable=False,
        server_default=text("TRUE"),
    )
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
