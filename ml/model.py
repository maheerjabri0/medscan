"""Transfer learning architectures (DenseNet121, EfficientNet-B0/B2) for chest X-ray classification."""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import torch
import torch.nn as nn
from torchvision import models

from ml.config import NUM_CLASSES, SUPPORTED_CLASSES


def build_model(
    arch: str = "densenet121",
    num_classes: int = NUM_CLASSES,
    pretrained: bool = True,
    dropout: float = 0.3,
) -> Tuple[nn.Module, nn.Module]:
    """Build model and return (model, gradcam_target_layer)."""
    arch_norm = arch.lower().strip()

    if arch_norm == "densenet121":
        weights = models.DenseNet121_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.densenet121(weights=weights)
        in_features = model.classifier.in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=dropout),
            nn.Linear(in_features, num_classes),
        )
        target_layer = model.features.denseblock4
        return model, target_layer

    if arch_norm == "efficientnet_b0":
        weights = models.EfficientNet_B0_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.efficientnet_b0(weights=weights)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=dropout),
            nn.Linear(in_features, num_classes),
        )
        target_layer = model.features[-1]
        return model, target_layer

    if arch_norm == "efficientnet_b2":
        weights = models.EfficientNet_B2_Weights.IMAGENET1K_V1 if pretrained else None
        model = models.efficientnet_b2(weights=weights)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=dropout),
            nn.Linear(in_features, num_classes),
        )
        target_layer = model.features[-1]
        return model, target_layer

    raise ValueError(
        f"Unsupported architecture '{arch}'. Choose from: densenet121, efficientnet_b0, efficientnet_b2."
    )


def save_checkpoint(
    path: Path,
    model: nn.Module,
    arch: str,
    epoch: int,
    val_macro_auc: float,
    classes: list[str] | None = None,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "architecture": arch,
            "epoch": epoch,
            "val_macro_auc": float(val_macro_auc),
            "classes": classes or SUPPORTED_CLASSES,
            "state_dict": model.state_dict(),
        },
        path,
    )


def load_checkpoint(path: Path, device: torch.device) -> Tuple[nn.Module, nn.Module, dict]:
    checkpoint = torch.load(path, map_location=device, weights_only=True)
    arch = checkpoint.get("architecture", "densenet121")
    classes = checkpoint.get("classes", SUPPORTED_CLASSES)
    model, target_layer = build_model(arch=arch, num_classes=len(classes), pretrained=False)
    model.load_state_dict(checkpoint["state_dict"])
    model.to(device)
    model.eval()
    return model, target_layer, checkpoint
