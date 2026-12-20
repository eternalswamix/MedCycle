import uuid

from sqlalchemy import text
from app.extensions import db


class Profile(db.Model):
    __tablename__ = "profiles"

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(150), nullable=False, unique=True)
    phone = db.Column(db.String(30), nullable=True)
    avatar_url = db.Column(db.Text, nullable=True)
    default_organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="SET NULL"),
        nullable=True,
    )
    default_store_id = db.Column(
        db.Uuid,
        db.ForeignKey("stores.id", ondelete="SET NULL"),
        nullable=True,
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
