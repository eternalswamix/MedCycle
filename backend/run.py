import os

from app import create_app

app = create_app()

if __name__ == "__main__":
    is_dev = os.getenv("FLASK_ENV", "production").strip().lower() == "development"
    port = int(os.getenv("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=is_dev)
