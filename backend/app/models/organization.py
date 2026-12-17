import uuid

from sqlalchemy import CheckConstraint, text
from app.extensions import db


class Organization(db.Model):
    __tablename__ = "organizations"

    __table_args__ = (
        CheckConstraint(
            "org_type IN ('pharmacy', 'hospital')",
            name="check_organization_type"
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    name = db.Column(db.String(150), nullable=False)
    org_type = db.Column(db.String(20), nullable=False)
    city = db.Column(db.String(100), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )
