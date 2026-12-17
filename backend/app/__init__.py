from flask import Flask
from flask_cors import CORS
from dotenv import load_dotenv

from app.config import Config
from app.extensions import db

load_dotenv()

def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)

    CORS(app)
    db.init_app(app)

    @app.route("/api/v1/health", methods=["GET"])
    def health():
        return {
            "status": "healthy",
            "message": "MediCycle AI backend is running"
        }, 200

    return app