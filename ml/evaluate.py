"""Independent test-set evaluation for MedScan AI checkpoints.

Computes Confusion Matrix, per-class Precision, Recall, F1-score, and ROC-AUC.
Never report model accuracy before executing this script on an independent held-out test split.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import classification_report, confusion_matrix, roc_auc_score
import torch
from torch.utils.data import DataLoader

from ml.config import SUPPORTED_CLASSES
from ml.dataset import ChestXRayDataset, get_transforms
from ml.model import load_checkpoint


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate MedScan AI model on held-out test data")
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--test-csv", type=Path, required=True)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--output-dir", type=Path, default=Path("ml/reports"))
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model, _, ckpt = load_checkpoint(args.checkpoint, device)
    classes = ckpt.get("classes", SUPPORTED_CLASSES)

    test_df = pd.read_csv(args.test_csv)
    test_ds = ChestXRayDataset(test_df, transform=get_transforms(is_train=False))
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False, num_workers=2)

    all_probs, all_labels = [], []
    with torch.no_grad():
        for images, labels in test_loader:
            logits = model(images.to(device))
            all_probs.append(torch.softmax(logits, dim=1).cpu().numpy())
            all_labels.append(labels.numpy())

    probs = np.concatenate(all_probs, axis=0)
    y_true = np.concatenate(all_labels, axis=0)
    y_pred = probs.argmax(axis=1)

    cm = confusion_matrix(y_true, y_pred, labels=list(range(len(classes))))
    report = classification_report(y_true, y_pred, target_names=classes, output_dict=True, zero_division=0)

    try:
        macro_auc = float(roc_auc_score(y_true, probs, multi_class="ovr", average="macro"))
        per_class_auc = {
            classes[i]: float(roc_auc_score((y_true == i).astype(int), probs[:, i]))
            for i in range(len(classes))
        }
    except ValueError:
        macro_auc = None
        per_class_auc = {}

    args.output_dir.mkdir(parents=True, exist_ok=True)
    metrics = {
        "checkpoint": str(args.checkpoint),
        "architecture": ckpt.get("architecture"),
        "num_test_samples": int(len(y_true)),
        "macro_roc_auc": macro_auc,
        "per_class_roc_auc": per_class_auc,
        "classification_report": report,
        "confusion_matrix": cm.tolist(),
        "classes": classes,
    }
    (args.output_dir / "evaluation_metrics.json").write_text(json.dumps(metrics, indent=2))

    fig, ax = plt.subplots(figsize=(7, 6))
    im = ax.imshow(cm, cmap="Blues")
    ax.set_xticks(range(len(classes)), labels=classes, rotation=30, ha="right")
    ax.set_yticks(range(len(classes)), labels=classes)
    ax.set_xlabel("Predicted label")
    ax.set_ylabel("True label")
    ax.set_title("Confusion Matrix (Independent Test Split)")
    for i in range(len(classes)):
        for j in range(len(classes)):
            ax.text(j, i, str(cm[i, j]), ha="center", va="center", color="white" if cm[i, j] > cm.max() / 2 else "black")
    fig.colorbar(im, ax=ax)
    fig.tight_layout()
    fig.savefig(args.output_dir / "confusion_matrix.png", dpi=160)
    plt.close(fig)

    print(json.dumps({"num_test_samples": len(y_true), "macro_roc_auc": macro_auc}, indent=2))


if __name__ == "__main__":
    main()
