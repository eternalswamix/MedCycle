"""Organization header extraction and validation helpers."""

from __future__ import annotations

import uuid
from typing import Tuple

from flask import jsonify, request

from app.extensions import db
from app.models import Organization


def get_validated_organization() -> Tuple[Organization | None, tuple | None]:
    """Validate X-Organization-Id header and verify the organization exists.

    Returns:
        (organization, None) on success, or (None, (json_response, status_code))
        when validation fails.
    """
    org_header = request.headers.get("X-Organization-Id")

    if not org_header:
        return None, (
            jsonify({
                "status": "error",
                "message": "X-Organization-Id header is required",
            }),
            400,
        )

    try:
        org_id = uuid.UUID(org_header)
    except (ValueError, TypeError, AttributeError):
        return None, (
            jsonify({
                "status": "error",
                "message": "Invalid organization UUID",
            }),
            400,
        )

    organization = db.session.get(Organization, org_id)
    if not organization:
        return None, (
            jsonify({
                "status": "error",
                "message": "Organization not found",
            }),
            404,
        )

    return organization, None
