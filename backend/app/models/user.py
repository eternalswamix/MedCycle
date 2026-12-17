import uuid

from sqlalchemy import text
from app.extensions import db


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)

    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(150), nullable=False, unique=True)
    password_hash = db.Column(db.Text, nullable=False)

    role = db.Column(
        db.String(30),
        nullable=False,
        server_default=text("'pharmacist'")
    )

    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()")
    )
