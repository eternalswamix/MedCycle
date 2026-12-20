from contextlib import contextmanager
from flask import current_app
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

db = SQLAlchemy()


def init_read_engine(app) -> None:
    """Create a dedicated AUTOCOMMIT PostgreSQL engine for read-only queries.

    Eliminates SQLAlchemy's per-request BEGIN and connection-return ROLLBACK
    round-trips (~500-750ms each over WAN) while leaving write transactions untouched.
    Skipped for SQLite/in-memory test databases so tests share a single connection.
    """
    uri = str(app.config.get("SQLALCHEMY_DATABASE_URI") or "")
    if not uri.startswith("postgresql"):
        app.extensions["read_engine"] = None
        return

    engine_opts = app.config.get("SQLALCHEMY_ENGINE_OPTIONS") or {}
    connect_args = dict(engine_opts.get("connect_args") or {})
    read_engine = create_engine(
        uri,
        pool_size=int(engine_opts.get("pool_size", 10)),
        max_overflow=int(engine_opts.get("max_overflow", 10)),
        pool_pre_ping=False,
        pool_recycle=int(engine_opts.get("pool_recycle", 900)),
        pool_timeout=int(engine_opts.get("pool_timeout", 15)),
        pool_reset_on_return=None,
        isolation_level="AUTOCOMMIT",
        connect_args=connect_args,
    )
    app.extensions["read_engine"] = read_engine


@contextmanager
def read_session():
    """Yield a fast AUTOCOMMIT read session on Postgres, or db.session in SQLite tests."""
    read_engine = current_app.extensions.get("read_engine")
    if read_engine is None:
        yield db.session
        return

    session = Session(bind=read_engine, expire_on_commit=False, autoflush=False)
    try:
        yield session
    finally:
        session.close()


@contextmanager
def read_connection():
    """Yield a fast AUTOCOMMIT DB connection on Postgres, or db.engine connection in tests."""
    engine = current_app.extensions.get("read_engine") or db.engine
    with engine.connect() as conn:
        yield conn
