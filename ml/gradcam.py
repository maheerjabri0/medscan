"""Grad-CAM model attention visualization for DenseNet121 and EfficientNet.

Important: Grad-CAM maps indicate regions that influenced the neural network output.
They are NOT confirmed anatomical disease locations or clinical diagnoses.
"""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import cv2
import numpy as np
from PIL import Image
import torch
import torch.nn as nn


class GradCAM:
    def __init__(self, model: nn.Module, target_layer: nn.Module) -> None:
        self.model = model
        self.target_layer = target_layer
        self.activations: torch.Tensor | None = None
        self.gradients: torch.Tensor | None = None
        self._fwd_handle = target_layer.register_forward_hook(self._save_activation)
        self._bwd_handle = target_layer.register_full_backward_hook(self._save_gradient)

    def _save_activation(self, _module: nn.Module, _inp: tuple, output: torch.Tensor) -> None:
        self.activations = output.detach()

    def _save_gradient(self, _module: nn.Module, _grad_in: tuple, grad_out: tuple) -> None:
        self.gradients = grad_out[0].detach()

    def close(self) -> None:
        self._fwd_handle.remove()
        self._bwd_handle.remove()

    def generate(self, input_tensor: torch.Tensor, class_idx: int) -> np.ndarray:
        self.model.zero_grad()
        logits = self.model(input_tensor)
        score = logits[:, class_idx].sum()
        score.backward()

        if self.activations is None or self.gradients is None:
            raise RuntimeError("Grad-CAM hooks did not capture activations/gradients.")

        weights = self.gradients.mean(dim=(2, 3), keepdim=True)
        cam = (weights * self.activations).sum(dim=1, keepdim=True)
        cam = torch.relu(cam)
        cam = cam.squeeze().cpu().numpy()

        cam_min, cam_max = float(cam.min()), float(cam.max())
        if cam_max - cam_min > 1e-8:
            cam = (cam - cam_min) / (cam_max - cam_min)
        else:
            cam = np.zeros_like(cam)
        return cam


def save_gradcam_visualizations(
    original_image_path: Path,
    cam_map: np.ndarray,
    output_dir: Path,
    scan_id: str,
    alpha: float = 0.45,
) -> Tuple[Path, Path]:
    """Save standalone attention heatmap PNG and blended overlay PNG."""
    output_dir.mkdir(parents=True, exist_ok=True)
    with Image.open(original_image_path) as img:
        orig_rgb = np.array(img.convert("RGB"))
    h, w = orig_rgb.shape[:2]

    cam_resized = cv2.resize(cam_map, (w, h), interpolation=cv2.INTER_CUBIC)
    cam_uint8 = np.uint8(np.clip(cam_resized, 0.0, 1.0) * 255)
    heatmap_bgr = cv2.applyColorMap(cam_uint8, cv2.COLORMAP_TURBO)
    heatmap_rgb = cv2.cvtColor(heatmap_bgr, cv2.COLOR_BGR2RGB)

    overlay_rgb = np.uint8(np.clip((1.0 - alpha) * orig_rgb + alpha * heatmap_rgb, 0, 255))

    heatmap_path = output_dir / f"{scan_id}_heatmap.png"
    overlay_path = output_dir / f"{scan_id}_overlay.png"
    Image.fromarray(heatmap_rgb).save(heatmap_path)
    Image.fromarray(overlay_rgb).save(overlay_path)
    return heatmap_path, overlay_path
