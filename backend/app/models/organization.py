import uuid

from sqlalchemy import CheckConstraint, text
from app.extensions import db


class Organization(db.Model):
    __tablename__ = "organizations"

    __table_args__ = (
        CheckConstraint(
            "org_type IN ('pharmacy', 'hospital', 'pharmacy_chain', 'clinic')",
            name="check_organization_type",
        ),
        CheckConstraint(
            "registration_mode IN ('single_pharmacy', 'multi_store')",
            name="check_registration_mode",
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    name = db.Column(db.String(150), nullable=False)
    org_type = db.Column(db.String(20), nullable=False)
    registration_mode = db.Column(
        db.String(30),
        nullable=False,
        server_default=text("'single_pharmacy'"),
    )
    phone = db.Column(db.String(30), nullable=True)
    email = db.Column(db.String(150), unique=True, index=True, nullable=True)
    address_line1 = db.Column(db.String(255), nullable=True)
    address_line2 = db.Column(db.String(255), nullable=True)
    city = db.Column(db.String(100), nullable=True)
    state = db.Column(db.String(100), nullable=True)
    pin_code = db.Column(db.String(20), nullable=True)
    gstin = db.Column(db.String(20), nullable=True)
    license_number = db.Column(db.String(80), nullable=True)
    is_active = db.Column(
        db.Boolean,
        nullable=False,
        server_default=text("TRUE"),
    )
    created_by = db.Column(db.Uuid, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )

    @property
    def is_multi_store(self) -> bool:
        """Return True when this organization operates in multi-store mode."""
        return self.registration_mode == "multi_store"

    @property
    def is_single_pharmacy(self) -> bool:
        """Return True when this workspace operates as a single-shop pharmacy."""
        return self.registration_mode == "single_pharmacy"
