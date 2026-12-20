"""MedScan AI — FastAPI Backend Server.

Run locally:
    uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend.database import get_db, init_db
from backend.security import (
    MAX_UPLOAD_MB,
    create_access_token,
    hash_password,
    sanitize_filename,
    sanitize_note,
    validate_xray_bytes,
    verify_access_token,
    verify_password,
)
from ml.inference import MedScanInferenceEngine

load_dotenv()

ROOT_DIR = Path(__file__).resolve().parent.parent
UPLOADS_DIR = (ROOT_DIR / "data" / "uploads").resolve()
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
GRADCAM_DIR = (ROOT_DIR / "data" / "gradcam").resolve()
GRADCAM_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGIN", "http://localhost:5173,http://localhost:3000").split(",")
    if o.strip()
]

app = FastAPI(
    title="MedScan AI — X-Ray Disease Detection API",
    description=(
        "Educational and research prototype API for chest X-ray analysis. "
        "Not clinically validated for diagnosis."
    ),
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

init_db()
inference_engine = MedScanInferenceEngine()


class RegisterPayload(BaseModel):
    email: str
    password: str
    full_name: str
    institution: str = ""


class LoginPayload(BaseModel):
    email: str
    password: str


class SettingsPayload(BaseModel):
    allow_training_use: bool = False
    default_heatmap_opacity: float = 0.45
    fastapi_endpoint_url: str = "http://localhost:8000"


def get_current_user(authorization: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization[7:].strip()
    payload = verify_access_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, email, full_name, institution, role, created_at FROM users WHERE id = ?",
            (payload["sub"],),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Account no longer exists.")
    return dict(row)


def serialize_scan(row: Any) -> dict[str, Any]:
    probs = json.loads(row["probabilities_json"]) if row["probabilities_json"] else None
    return {
        "id": row["id"],
        "original_filename": row["original_filename"],
        "mime_type": row["mime_type"],
        "file_size_bytes": row["file_size_bytes"],
        "width": row["width"],
        "height": row["height"],
        "color_channels": row["color_channels"],
        "sha256_hash": row["sha256_hash"],
        "study_note": row["study_note"],
        "analysis_status": row["analysis_status"],
        "predicted_class": row["predicted_class"],
        "confidence": row["confidence"],
        "probabilities": probs,
        "abnormality_category": row["abnormality_category"],
        "model_architecture": row["model_architecture"],
        "gradcam_available": bool(row["gradcam_available"]),
        "image_url": f"/api/uploads/{row['id']}",
        "heatmap_url": f"/api/gradcam/{row['id']}/heatmap" if row["gradcam_available"] else None,
        "overlay_url": f"/api/gradcam/{row['id']}/overlay" if row["gradcam_available"] else None,
        "created_at": row["created_at"],
        "disclaimer": (
            "Educational and research prototype only. Not a clinically validated diagnostic system. "
            "Consult a qualified radiologist for clinical interpretation."
        ),
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    with get_db() as conn:
        total = conn.execute("SELECT COUNT(*) FROM scans").fetchone()[0]
    status = inference_engine.get_status()
    return {
        "status": "ok",
        "service": "MedScan AI FastAPI Backend",
        "database": "sqlite",
        "total_records": int(total),
        "model_status": status["status"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/model-status")
def model_status() -> dict[str, Any]:
    return inference_engine.get_status()


@app.post("/api/auth/register", status_code=201)
def register(body: RegisterPayload) -> dict[str, Any]:
    email = body.email.strip().lower()
    if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        raise HTTPException(status_code=400, detail="Valid email address is required.")
    if len(body.full_name.strip()) < 2:
        raise HTTPException(status_code=400, detail="Full name must be at least 2 characters.")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")

    user_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Email is already registered.")
        conn.execute(
            "INSERT INTO users (id, email, full_name, institution, role, password_hash, created_at) "
            "VALUES (?, ?, ?, ?, 'researcher', ?, ?)",
            (user_id, email, body.full_name.strip()[:80], body.institution.strip()[:100], hash_password(body.password), created_at),
        )
        conn.execute(
            "INSERT INTO user_settings (user_id, allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at) "
            "VALUES (?, 0, 0.45, 'http://localhost:8000', ?)",
            (user_id, created_at),
        )

    return {
        "token": create_access_token(user_id),
        "user": {
            "id": user_id,
            "email": email,
            "full_name": body.full_name.strip()[:80],
            "institution": body.institution.strip()[:100],
            "role": "researcher",
            "created_at": created_at,
        },
    }


@app.post("/api/auth/login")
def login(body: LoginPayload) -> dict[str, Any]:
    email = body.email.strip().lower()
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, email, full_name, institution, role, password_hash, created_at FROM users WHERE email = ?",
            (email,),
        ).fetchone()
    if not row or not verify_password(body.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    return {
        "token": create_access_token(row["id"]),
        "user": {
            "id": row["id"],
            "email": row["email"],
            "full_name": row["full_name"],
            "institution": row["institution"],
            "role": row["role"],
            "created_at": row["created_at"],
        },
    }


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


@app.post("/api/analyze")
async def analyze_xray(
    file: UploadFile = File(...),
    study_note: str = Form(default=""),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    try:
        mime_type, ext, width, height, channels = validate_xray_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    scan_id = str(uuid.uuid4())
    stored_filename = f"{scan_id}{ext}"
    target_path = (UPLOADS_DIR / stored_filename).resolve()
    if UPLOADS_DIR not in target_path.parents:
        raise HTTPException(status_code=400, detail="Invalid storage path.")
    target_path.write_bytes(raw_bytes)

    sha256_hash = hashlib.sha256(raw_bytes).hexdigest()
    created_at = datetime.now(timezone.utc).isoformat()
    safe_note = sanitize_note(study_note)

    # Run honest PyTorch inference (returns MODEL_NOT_CONFIGURED if weights are absent)
    result = inference_engine.predict(
        image_path=target_path,
        gradcam_dir=GRADCAM_DIR,
        scan_id=scan_id,
    )

    predicted_class = result.get("predicted_class")
    confidence = result.get("confidence")
    probabilities = result.get("probabilities")
    analysis_status = result["status"]
    gradcam_available = 1 if result.get("gradcam_available") else 0

    if analysis_status == "MODEL_NOT_CONFIGURED":
        abnormality_category = "Pending Model"
    elif predicted_class == "Normal Chest X-ray":
        abnormality_category = "Normal"
    else:
        abnormality_category = "Abnormal"

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO scans (
                id, user_id, original_filename, stored_filename, mime_type, file_size_bytes,
                width, height, color_channels, sha256_hash, study_note,
                analysis_status, predicted_class, confidence, probabilities_json,
                abnormality_category, model_architecture, gradcam_available, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                scan_id,
                user["id"],
                sanitize_filename(file.filename or "xray.png"),
                stored_filename,
                mime_type,
                len(raw_bytes),
                width,
                height,
                channels,
                sha256_hash,
                safe_note,
                analysis_status,
                predicted_class,
                confidence,
                json.dumps(probabilities) if probabilities else None,
                abnormality_category,
                result.get("architecture"),
                gradcam_available,
                created_at,
            ),
        )
        saved = conn.execute(
            "SELECT * FROM scans WHERE id = ? AND user_id = ?", (scan_id, user["id"])
        ).fetchone()

    return {
        "scan": serialize_scan(saved),
        "model_status": inference_engine.get_status(),
        "validation": {
            "format_verified": True,
            "magic_bytes_ok": True,
            "width": width,
            "height": height,
            "channels": channels,
            "sha256": sha256_hash,
            "max_upload_mb": MAX_UPLOAD_MB,
            "preprocessing_target": "224x224 RGB tensor, ImageNet mean/std normalization",
        },
    }


@app.get("/api/history")
def list_history(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT 200",
            (user["id"],),
        ).fetchall()
    return {"items": [serialize_scan(r) for r in rows], "count": len(rows)}


@app.get("/api/history/{scan_id}")
def get_history_item(scan_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM scans WHERE id = ? AND user_id = ?", (scan_id, user["id"])
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Scan record not found.")
    return {"scan": serialize_scan(row), "model_status": inference_engine.get_status()}


@app.delete("/api/history/{scan_id}")
def delete_history_item(scan_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            "SELECT stored_filename FROM scans WHERE id = ? AND user_id = ?",
            (scan_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Scan record not found.")
        conn.execute("DELETE FROM scans WHERE id = ? AND user_id = ?", (scan_id, user["id"]))

    file_path = (UPLOADS_DIR / Path(row["stored_filename"]).name).resolve()
    if UPLOADS_DIR in file_path.parents and file_path.exists():
        file_path.unlink()

    for suffix in ("heatmap", "overlay"):
        cam_path = (GRADCAM_DIR / f"{scan_id}_{suffix}.png").resolve()
        if GRADCAM_DIR in cam_path.parents and cam_path.exists():
            cam_path.unlink()

    return {"deleted": True, "id": scan_id}


@app.get("/api/uploads/{scan_id}")
def get_upload(scan_id: str, user: dict[str, Any] = Depends(get_current_user)) -> FileResponse:
    with get_db() as conn:
        row = conn.execute(
            "SELECT stored_filename, mime_type FROM scans WHERE id = ? AND user_id = ?",
            (scan_id, user["id"]),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Image not found.")
    file_path = (UPLOADS_DIR / Path(row["stored_filename"]).name).resolve()
    if UPLOADS_DIR not in file_path.parents or not file_path.exists():
        raise HTTPException(status_code=404, detail="Stored image missing.")
    return FileResponse(file_path, media_type=row["mime_type"])


@app.get("/api/gradcam/{scan_id}/{variant}")
def get_gradcam_asset(
    scan_id: str,
    variant: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> FileResponse:
    if variant not in {"heatmap", "overlay"}:
        raise HTTPException(status_code=400, detail="Variant must be heatmap or overlay.")
    with get_db() as conn:
        row = conn.execute(
            "SELECT gradcam_available FROM scans WHERE id = ? AND user_id = ?",
            (scan_id, user["id"]),
        ).fetchone()
    if not row or not row["gradcam_available"]:
        raise HTTPException(status_code=404, detail="Grad-CAM output unavailable for this scan.")
    cam_path = (GRADCAM_DIR / f"{scan_id}_{variant}.png").resolve()
    if GRADCAM_DIR not in cam_path.parents or not cam_path.exists():
        raise HTTPException(status_code=404, detail="Grad-CAM file missing.")
    return FileResponse(cam_path, media_type="image/png")


@app.patch("/api/settings")
def update_settings(
    body: SettingsPayload,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    opacity = max(0.1, min(float(body.default_heatmap_opacity), 0.9))
    now = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO user_settings (user_id, allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                allow_training_use = excluded.allow_training_use,
                default_heatmap_opacity = excluded.default_heatmap_opacity,
                fastapi_endpoint_url = excluded.fastapi_endpoint_url,
                updated_at = excluded.updated_at
            """,
            (user["id"], 1 if body.allow_training_use else 0, opacity, body.fastapi_endpoint_url.strip()[:200], now),
        )
    return {
        "allow_training_use": body.allow_training_use,
        "default_heatmap_opacity": opacity,
        "fastapi_endpoint_url": body.fastapi_endpoint_url.strip()[:200],
        "updated_at": now,
    }
