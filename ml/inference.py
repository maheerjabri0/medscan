"""Honest PyTorch inference engine for MedScan AI.

Never generates fabricated predictions or random confidence scores.
If trained weights are not available, returns MODEL_NOT_CONFIGURED explicitly.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from ml.config import (
    CONFIDENCE_THRESHOLD,
    DEFAULT_ARCH,
    DEFAULT_CHECKPOINT,
    ENTROPY_THRESHOLD,
    IMAGE_SIZE,
    SUPPORTED_CLASSES,
)


class MedScanInferenceEngine:
    def __init__(self, checkpoint_path: Path | None = None) -> None:
        self.checkpoint_path = (checkpoint_path or DEFAULT_CHECKPOINT).resolve()
        self.model = None
        self.target_layer = None
        self.classes = list(SUPPORTED_CLASSES)
        self.architecture = DEFAULT_ARCH
        self.device = None
        self.val_macro_auc: float | None = None
        self._load_error: str | None = None
        self._try_load()

    def _try_load(self) -> None:
        if not self.checkpoint_path.exists():
            self._load_error = f"Checkpoint not found at {self.checkpoint_path}"
            return
        try:
            import torch
            from ml.model import load_checkpoint

            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
            self.model, self.target_layer, ckpt = load_checkpoint(self.checkpoint_path, self.device)
            self.architecture = ckpt.get("architecture", DEFAULT_ARCH)
            self.classes = ckpt.get("classes", list(SUPPORTED_CLASSES))
            self.val_macro_auc = ckpt.get("val_macro_auc")
            self._load_error = None
        except Exception as exc:
            self.model = None
            self.target_layer = None
            self._load_error = f"Failed to load checkpoint: {exc}"

    def is_ready(self) -> bool:
        return self.model is not None

    def get_status(self) -> dict[str, Any]:
        return {
            "configured": self.is_ready(),
            "status": "READY" if self.is_ready() else "MODEL_NOT_CONFIGURED",
            "runtime": "fastapi-pytorch",
            "checkpoint_found": str(self.checkpoint_path) if self.checkpoint_path.exists() else None,
            "expected_checkpoint_path": str(DEFAULT_CHECKPOINT),
            "architecture": self.architecture,
            "input_size": list(IMAGE_SIZE),
            "supported_classes": self.classes,
            "gradcam_supported": True,
            "gradcam_active": self.is_ready(),
            "val_macro_auc": self.val_macro_auc,
            "message": (
                f"Trained {self.architecture} checkpoint loaded on {self.device}."
                if self.is_ready()
                else (self._load_error or "No trained model checkpoint loaded.")
            ),
            "setup_commands": [
                "pip install -r backend/requirements.txt -r ml/requirements.txt",
                "python3 ml/train.py --manifest datasets/manifest.csv --data-dir datasets --arch densenet121 --epochs 25",
                "uvicorn backend.main:app --host 0.0.0.0 --port 8000",
            ],
        }

    def predict(
        self,
        image_path: Path,
        gradcam_dir: Path | None = None,
        scan_id: str | None = None,
    ) -> dict[str, Any]:
        if not self.is_ready() or self.model is None or self.device is None:
            return {
                "status": "MODEL_NOT_CONFIGURED",
                "predicted_class": None,
                "confidence": None,
                "probabilities": None,
                "architecture": None,
                "gradcam_available": False,
                "message": "MODEL NOT CONFIGURED — train or load a real PyTorch checkpoint to enable inference.",
            }

        import torch
        from PIL import Image
        from ml.dataset import get_transforms
        from ml.gradcam import GradCAM, save_gradcam_visualizations

        transform = get_transforms(is_train=False)
        with Image.open(image_path) as img:
            rgb = img.convert("RGB")
        input_tensor = transform(rgb).unsqueeze(0).to(self.device)

        with torch.no_grad():
            logits = self.model(input_tensor)
            probs = torch.softmax(logits, dim=1).squeeze(0).cpu().numpy()

        top_idx = int(probs.argmax())
        top_conf = float(probs[top_idx])
        entropy = float(-sum(p * math.log(max(float(p), 1e-12)) for p in probs))
        prob_map = {self.classes[i]: round(float(probs[i]), 6) for i in range(len(self.classes))}

        is_uncertain = top_conf < CONFIDENCE_THRESHOLD or entropy > ENTROPY_THRESHOLD
        status = "UNCERTAIN" if is_uncertain else "COMPLETED"

        gradcam_ok = False
        if gradcam_dir is not None and scan_id is not None and self.target_layer is not None:
            try:
                cam = GradCAM(self.model, self.target_layer)
                try:
                    cam_map = cam.generate(input_tensor, top_idx)
                finally:
                    cam.close()
                save_gradcam_visualizations(image_path, cam_map, gradcam_dir, scan_id)
                gradcam_ok = True
            except Exception:
                gradcam_ok = False

        return {
            "status": status,
            "predicted_class": self.classes[top_idx],
            "confidence": round(top_conf, 6),
            "entropy": round(entropy, 6),
            "probabilities": prob_map,
            "architecture": self.architecture,
            "gradcam_available": gradcam_ok,
        }
