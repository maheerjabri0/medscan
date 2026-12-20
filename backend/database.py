"""SQLite persistence layer for MedScan AI (FastAPI backend)."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

DB_PATH = Path(os.getenv("MEDSCAN_DB_PATH", "data/medscan.db")).resolve()


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                full_name TEXT NOT NULL,
                institution TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT 'researcher',
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_settings (
                user_id TEXT PRIMARY KEY,
                allow_training_use INTEGER NOT NULL DEFAULT 0,
                default_heatmap_opacity REAL NOT NULL DEFAULT 0.45,
                fastapi_endpoint_url TEXT NOT NULL DEFAULT 'http://localhost:8000',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS scans (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                color_channels INTEGER NOT NULL,
                sha256_hash TEXT NOT NULL,
                study_note TEXT NOT NULL DEFAULT '',
                analysis_status TEXT NOT NULL,
                predicted_class TEXT,
                confidence REAL,
                probabilities_json TEXT,
                abnormality_category TEXT NOT NULL,
                model_architecture TEXT,
                gradcam_available INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_scans_user_created ON scans(user_id, created_at DESC);
            """
        )


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
