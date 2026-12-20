"""Role-Based Access Control (RBAC) and Audit Logging helpers."""

from __future__ import annotations

from typing import Any
import uuid

from flask import request

from app.extensions import db
from app.models import AuditLog

ROLE_DEFINITIONS: dict[str, dict[str, Any]] = {
    "owner": {
        "name": "owner",
        "display_name": "Owner",
        "description": "Full organization, store, team, and inventory governance.",
        "hierarchy_rank": 100,
    },
    "admin": {
        "name": "admin",
        "display_name": "Admin",
        "description": "Manage stores, team members, and all operational inventory workflows.",
        "hierarchy_rank": 80,
    },
    "pharmacist": {
        "name": "pharmacist",
        "display_name": "Pharmacist",
        "description": "Manage medicines, batches, safety quarantines, risk analysis, and dispensing.",
        "hierarchy_rank": 60,
    },
    "inventory_manager": {
        "name": "inventory_manager",
        "display_name": "Inventory Manager",
        "description": "Manage catalog, incoming batches, stock updates, and demand forecasts.",
        "hierarchy_rank": 50,
    },
    "staff": {
        "name": "staff",
        "display_name": "Staff",
        "description": "View inventory and record routine stock additions and dispensing transactions.",
        "hierarchy_rank": 30,
    },
    "viewer": {
        "name": "viewer",
        "display_name": "Read-only Viewer",
        "description": "View-only access to dashboards, inventory, batches, risk alerts, and forecasts.",
        "hierarchy_rank": 10,
    },
}

VALID_ROLES = frozenset(ROLE_DEFINITIONS.keys())

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "owner": frozenset({
        "org.view", "org.manage", "org.create",
        "store.view", "store.manage",
        "team.view", "team.manage", "audit.view",
        "inventory.view", "inventory.manage",
        "batch.view", "batch.create", "batch.update", "batch.quarantine",
        "sales.view", "sales.record",
        "risk.view", "risk.analyze",
        "forecast.view", "forecast.generate",
    }),
    "admin": frozenset({
        "org.view", "org.manage",
        "store.view", "store.manage",
        "team.view", "team.manage", "audit.view",
        "inventory.view", "inventory.manage",
        "batch.view", "batch.create", "batch.update", "batch.quarantine",
        "sales.view", "sales.record",
        "risk.view", "risk.analyze",
        "forecast.view", "forecast.generate",
    }),
    "pharmacist": frozenset({
        "org.view", "store.view",
        "inventory.view", "inventory.manage",
        "batch.view", "batch.create", "batch.update", "batch.quarantine",
        "sales.view", "sales.record",
        "risk.view", "risk.analyze",
        "forecast.view", "forecast.generate",
    }),
    "inventory_manager": frozenset({
        "org.view", "store.view",
        "inventory.view", "inventory.manage",
        "batch.view", "batch.create", "batch.update",
        "sales.view", "sales.record",
        "risk.view", "risk.analyze",
        "forecast.view", "forecast.generate",
    }),
    "staff": frozenset({
        "org.view", "store.view",
        "inventory.view",
        "batch.view", "batch.create", "batch.update",
        "sales.view", "sales.record",
        "risk.view",
        "forecast.view",
    }),
    "viewer": frozenset({
        "org.view", "store.view",
        "inventory.view",
        "batch.view",
        "sales.view",
        "risk.view",
        "forecast.view",
    }),
}


def get_role_permissions(role: str | None) -> list[str]:
    if not role or role not in ROLE_PERMISSIONS:
        return []
    return sorted(ROLE_PERMISSIONS[role])


def has_permission(role: str | None, permission: str) -> bool:
    if not role:
        return False
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def can_assign_role(actor_role: str | None, target_role: str) -> bool:
    if target_role not in VALID_ROLES or not actor_role or actor_role not in VALID_ROLES:
        return False
    if actor_role == "owner":
        return True
    if actor_role == "admin":
        return target_role not in ("owner", "admin") or target_role == "admin"
    return False


def can_modify_member(actor_role: str | None, target_member_role: str) -> bool:
    if not actor_role or actor_role not in VALID_ROLES:
        return False
    if actor_role == "owner":
        return True
    if actor_role == "admin":
        return target_member_role != "owner"
    return False


def record_audit_log(
    action: str,
    resource_type: str,
    resource_id: str | uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    store_id: uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Append an audit log entry inside the current session without committing."""
    ip_address = None
    user_agent = None
    try:
        forwarded_for = request.headers.get("X-Forwarded-For")
        ip_address = (
            forwarded_for.split(",")[0].strip()[:64]
            if forwarded_for
            else (request.remote_addr or "")[:64] or None
        )
        raw_ua = request.headers.get("User-Agent")
        user_agent = raw_ua[:255] if raw_ua else None
    except RuntimeError:
        pass

    sanitized_details = {}
    if details:
        for k, v in details.items():
            key_lower = str(k).lower()
            if any(s in key_lower for s in ("password", "secret", "token", "jwt", "key")):
                continue
            sanitized_details[str(k)] = v

    entry = AuditLog(
        organization_id=organization_id,
        store_id=store_id,
        actor_user_id=actor_user_id,
        action=action[:80],
        resource_type=resource_type[:50],
        resource_id=str(resource_id)[:64] if resource_id is not None else None,
        details=sanitized_details,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.session.add(entry)
