
from flask import Flask
from flask_cors import CORS
from dotenv import load_dotenv

load_dotenv()

from app.config import Config
from app.extensions import db
from app.routes.batches import batches_bp
from app.routes.forecast import forecast_bp
from app.routes.medicines import medicines_bp
from app.routes.risk import risk_bp


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    CORS(app)
    db.init_app(app)
    app.register_blueprint(batches_bp, url_prefix="/api/v1")
    app.register_blueprint(forecast_bp, url_prefix="/api/v1")
    app.register_blueprint(medicines_bp, url_prefix="/api/v1")
    app.register_blueprint(risk_bp, url_prefix="/api/v1")

    @app.route("/api/v1/health", methods=["GET"])
    def health():
        return {
            "status": "healthy",
            "message": "MediCycle AI backend is running"
        }, 200

    return app
