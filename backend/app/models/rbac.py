import uuid

from sqlalchemy import CheckConstraint, UniqueConstraint, text
from app.extensions import db


class OrganizationMember(db.Model):
    __tablename__ = "organization_members"

    __table_args__ = (
        UniqueConstraint("organization_id", "user_id", name="uq_org_member"),
        CheckConstraint(
            "role IN ('owner', 'admin', 'pharmacist', 'inventory_manager', 'staff', 'viewer')",
            name="check_org_member_role",
        ),
        CheckConstraint(
            "status IN ('active', 'inactive', 'suspended')",
            name="check_org_member_status",
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = db.Column(
        db.Uuid,
        db.ForeignKey("profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role = db.Column(db.String(30), nullable=False)
    all_stores_access = db.Column(
        db.Boolean,
        nullable=False,
        server_default=text("FALSE"),
    )
    status = db.Column(
        db.String(20),
        nullable=False,
        server_default=text("'active'"),
    )
    invited_by = db.Column(
        db.Uuid,
        db.ForeignKey("profiles.id", ondelete="SET NULL"),
        nullable=True,
    )
    joined_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )


class StoreMembership(db.Model):
    __tablename__ = "store_memberships"

    __table_args__ = (
        UniqueConstraint("store_id", "user_id", name="uq_store_membership"),
        CheckConstraint(
            "role_override IS NULL OR role_override IN ('owner', 'admin', 'pharmacist', 'inventory_manager', 'staff', 'viewer')",
            name="check_store_role_override",
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    store_id = db.Column(
        db.Uuid,
        db.ForeignKey("stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = db.Column(
        db.Uuid,
        db.ForeignKey("profiles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role_override = db.Column(db.String(30), nullable=True)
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


class Invitation(db.Model):
    __tablename__ = "invitations"

    __table_args__ = (
        CheckConstraint(
            "role IN ('owner', 'admin', 'pharmacist', 'inventory_manager', 'staff', 'viewer')",
            name="check_invitation_role",
        ),
        CheckConstraint(
            "status IN ('pending', 'accepted', 'revoked', 'expired')",
            name="check_invitation_status",
        ),
    )

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    store_id = db.Column(
        db.Uuid,
        db.ForeignKey("stores.id", ondelete="CASCADE"),
        nullable=True,
    )
    email = db.Column(db.String(150), nullable=False, index=True)
    role = db.Column(db.String(30), nullable=False)
    all_stores_access = db.Column(
        db.Boolean,
        nullable=False,
        server_default=text("FALSE"),
    )
    token_hash = db.Column(db.String(128), nullable=False, unique=True)
    status = db.Column(
        db.String(20),
        nullable=False,
        server_default=text("'pending'"),
    )
    invited_by = db.Column(
        db.Uuid,
        db.ForeignKey("profiles.id", ondelete="SET NULL"),
        nullable=True,
    )
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    accepted_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )


class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.Uuid, primary_key=True, default=uuid.uuid4)
    organization_id = db.Column(
        db.Uuid,
        db.ForeignKey("organizations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    store_id = db.Column(
        db.Uuid,
        db.ForeignKey("stores.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_user_id = db.Column(
        db.Uuid,
        db.ForeignKey("profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action = db.Column(db.String(80), nullable=False)
    resource_type = db.Column(db.String(50), nullable=False)
    resource_id = db.Column(db.String(64), nullable=True)
    details = db.Column(db.JSON, nullable=False, default=dict)
    ip_address = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(255), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        server_default=text("NOW()"),
    )
