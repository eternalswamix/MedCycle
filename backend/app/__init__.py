"""MediCycle AI Flask application factory and security middleware."""

from __future__ import annotations

import os
import threading
import time
import uuid

from dotenv import load_dotenv
from flask import Flask, g, jsonify, request
from flask_cors import CORS
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

load_dotenv()

from app.config import Config
from app.extensions import db, init_read_engine, read_connection
from app.routes.auth import auth_bp
from app.routes.batches import batches_bp
from app.routes.dashboard import dashboard_bp
from app.routes.forecast import forecast_bp
from app.routes.medicines import medicines_bp
from app.routes.organizations import orgs_bp
from app.routes.risk import risk_bp
from app.routes.sales import sales_bp
from app.routes.team import team_bp
from app.services.auth import warm_jwks_cache
from app.services.security import apply_rate_limit, configure_logging
from app.services.warmer import warm_startup_caches


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    configure_logging(app)

    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": app.config.get("CORS_ORIGINS", ["http://localhost:5173"]),
                "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                "allow_headers": [
                    "Content-Type",
                    "Authorization",
                    "X-Organization-Id",
                    "X-Store-Id",
                ],
                "supports_credentials": False,
                "max_age": 600,
            }
        },
    )

    db.init_app(app)
    init_read_engine(app)

    app.register_blueprint(auth_bp, url_prefix="/api/v1")
    app.register_blueprint(dashboard_bp, url_prefix="/api/v1")
    app.register_blueprint(orgs_bp, url_prefix="/api/v1")
    app.register_blueprint(team_bp, url_prefix="/api/v1")
    app.register_blueprint(batches_bp, url_prefix="/api/v1")
    app.register_blueprint(forecast_bp, url_prefix="/api/v1")
    app.register_blueprint(medicines_bp, url_prefix="/api/v1")
    app.register_blueprint(risk_bp, url_prefix="/api/v1")
    app.register_blueprint(sales_bp, url_prefix="/api/v1")

    should_warm = (
        not app.config.get("TESTING")
        and app.config.get("SQLALCHEMY_DATABASE_URI")
        and (not app.debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true")
    )
    warm_state_lock = threading.Lock()
    warm_started = False

    def _trigger_post_boot_warm():
        nonlocal warm_started
        if not should_warm or warm_started:
            return
        with warm_state_lock:
            if warm_started:
                return
            warm_started = True

        def _warm_backend_connections():
            warm_jwks_cache(
                app.config.get("SUPABASE_URL"),
                app.config.get("SUPABASE_JWKS_URL"),
            )
            warm_startup_caches(app)
            with app.app_context():
                try:
                    with db.engine.connect() as conn:
                        conn.execute(text("SELECT 1"))
                except Exception:
                    pass

        threading.Thread(target=_warm_backend_connections, daemon=True, name="mc-startup-warm").start()

    @app.before_request
    def _before_request():
        _trigger_post_boot_warm()
        g.request_start_time = time.monotonic()
        g.request_id = str(uuid.uuid4())
        g.current_user = None
        g.current_user_id = None
        g.current_org_id = None
        g.current_store_id = None
        g.tenant_context = None

        if request.method == "OPTIONS":
            return None

        if request.path.startswith("/api/v1/"):
            limited = apply_rate_limit("api", 240, 60, app)
            if limited is not None:
                return limited
        return None

    @app.after_request
    def _after_request(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["X-Request-Id"] = getattr(g, "request_id", "")

        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store, max-age=0"
            response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
            response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"

        if request.is_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        duration_ms = round((time.monotonic() - getattr(g, "request_start_time", time.monotonic())) * 1000, 2)
        response.headers["X-Response-Time-Ms"] = str(duration_ms)
        app.logger.info(
            "api_request",
            extra={
                "structured": {
                    "request_id": getattr(g, "request_id", None),
                    "method": request.method,
                    "path": request.path,
                    "status": response.status_code,
                    "duration_ms": duration_ms,
                    "user_id": getattr(g, "current_user_id", None),
                    "organization_id": getattr(g, "current_org_id", None),
                    "store_id": getattr(g, "current_store_id", None),
                }
            },
        )
        return response

    @app.errorhandler(400)
    def _bad_request(_err):
        return jsonify({
            "status": "error",
            "code": "BAD_REQUEST",
            "message": "Please check your details and try again.",
        }), 400

    @app.errorhandler(404)
    def _not_found(_err):
        return jsonify({
            "status": "error",
            "code": "NOT_FOUND",
            "message": "We couldn't find what you were looking for.",
        }), 404

    @app.errorhandler(405)
    def _method_not_allowed(_err):
        return jsonify({
            "status": "error",
            "code": "METHOD_NOT_ALLOWED",
            "message": "This action isn't supported here.",
        }), 405

    @app.errorhandler(413)
    def _payload_too_large(_err):
        return jsonify({
            "status": "error",
            "code": "PAYLOAD_TOO_LARGE",
            "message": "The information entered is too large. Please shorten it and try again.",
        }), 413

    @app.errorhandler(500)
    def _internal_error(_err):
        return jsonify({
            "status": "error",
            "code": "INTERNAL_ERROR",
            "message": "Something went wrong on our side. Please wait a moment and try again.",
        }), 500

    @app.route("/api/v1/health", methods=["GET"])
    def health():
        db_status = "disconnected"
        http_status = 503
        try:
            with read_connection() as conn:
                conn.execute(text("SELECT 1"))
            db_status = "connected"
            http_status = 200
        except SQLAlchemyError:
            db_status = "unavailable"
            http_status = 503

        return jsonify({
            "status": "healthy" if db_status == "connected" else "degraded",
            "database": db_status,
            "message": (
                "Pill Safe backend is running"
                if db_status == "connected"
                else "Database connection unavailable"
            ),
        }), http_status

    return app
