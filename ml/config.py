"""Shared configuration for MedScan AI deep learning training & inference."""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
WEIGHTS_DIR = ROOT_DIR / "ml" / "weights"
DEFAULT_CHECKPOINT = Path(
    os.getenv("MEDSCAN_MODEL_PATH", str(WEIGHTS_DIR / "medscan_densenet121.pt"))
)
DEFAULT_ARCH = os.getenv("MEDSCAN_MODEL_ARCH", "densenet121")

SUPPORTED_CLASSES: list[str] = [
    "Normal Chest X-ray",
    "Pneumonia",
    "Tuberculosis (TB)",
    "Cardiomegaly",
    "Pleural Effusion",
]

NUM_CLASSES = len(SUPPORTED_CLASSES)
IMAGE_SIZE = (224, 224)
IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)

# Predictions below this top-1 probability or above entropy threshold are flagged uncertain
CONFIDENCE_THRESHOLD = 0.55
ENTROPY_THRESHOLD = 1.25
