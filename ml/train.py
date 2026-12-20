"""Training pipeline for MedScan AI chest X-ray classifiers (DenseNet121 / EfficientNet).

Usage:
    python3 ml/train.py \\
      --manifest datasets/manifest.csv \\
      --data-dir datasets \\
      --arch densenet121 \\
      --epochs 25 \\
      --batch-size 16
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import numpy as np
from sklearn.metrics import roc_auc_score
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from tqdm import tqdm

from ml.config import NUM_CLASSES, SUPPORTED_CLASSES, WEIGHTS_DIR
from ml.dataset import (
    ChestXRayDataset,
    build_class_weights,
    build_weighted_sampler,
    get_transforms,
    load_manifest,
    patient_level_split,
)
from ml.model import build_model, save_checkpoint


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


def evaluate_epoch(model: nn.Module, loader: DataLoader, criterion: nn.Module, device: torch.device) -> tuple[float, float]:
    model.eval()
    total_loss = 0.0
    all_probs = []
    all_labels = []
    with torch.no_grad():
        for images, labels in loader:
            images = images.to(device)
            labels = labels.to(device)
            logits = model(images)
            loss = criterion(logits, labels)
            total_loss += float(loss.item()) * images.size(0)
            all_probs.append(torch.softmax(logits, dim=1).cpu().numpy())
            all_labels.append(labels.cpu().numpy())

    probs = np.concatenate(all_probs, axis=0)
    labels_np = np.concatenate(all_labels, axis=0)
    avg_loss = total_loss / max(len(loader.dataset), 1)
    try:
        macro_auc = float(roc_auc_score(labels_np, probs, multi_class="ovr", average="macro"))
    except ValueError:
        macro_auc = 0.0
    return avg_loss, macro_auc


def main() -> None:
    parser = argparse.ArgumentParser(description="Train MedScan AI chest X-ray classifier")
    parser.add_argument("--manifest", type=Path, required=True, help="CSV manifest (image_path, patient_id, label)")
    parser.add_argument("--data-dir", type=Path, required=True, help="Root directory containing images")
    parser.add_argument("--arch", type=str, default="densenet121", choices=["densenet121", "efficientnet_b0", "efficientnet_b2"])
    parser.add_argument("--epochs", type=int, default=25)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--weight-decay", type=float, default=1e-4)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--patience", type=int, default=6)
    parser.add_argument("--output-dir", type=Path, default=WEIGHTS_DIR)
    args = parser.parse_args()

    set_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    df = load_manifest(args.manifest, args.data_dir)
    train_df, val_df, test_df = patient_level_split(df, val_size=0.15, test_size=0.15, seed=args.seed)

    # Save held-out test split manifest so ml/evaluate.py measures strictly independent performance
    args.output_dir.mkdir(parents=True, exist_ok=True)
    test_manifest_path = args.output_dir / "held_out_test_split.csv"
    test_df.to_csv(test_manifest_path, index=False)

    train_ds = ChestXRayDataset(train_df, transform=get_transforms(is_train=True))
    val_ds = ChestXRayDataset(val_df, transform=get_transforms(is_train=False))

    sampler = build_weighted_sampler(train_df, num_classes=NUM_CLASSES)
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, sampler=sampler, num_workers=2, pin_memory=True)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False, num_workers=2, pin_memory=True)

    model, _ = build_model(arch=args.arch, num_classes=NUM_CLASSES, pretrained=True)
    model.to(device)

    class_weights = build_class_weights(train_df, num_classes=NUM_CLASSES).to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    best_auc = -1.0
    epochs_no_improve = 0
    history = []
    checkpoint_path = args.output_dir / f"medscan_{args.arch}.pt"

    for epoch in range(1, args.epochs + 1):
        model.train()
        running_loss = 0.0
        for images, labels in tqdm(train_loader, desc=f"Epoch {epoch}/{args.epochs}"):
            images = images.to(device)
            labels = labels.to(device)
            optimizer.zero_grad()
            logits = model(images)
            loss = criterion(logits, labels)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=2.0)
            optimizer.step()
            running_loss += float(loss.item()) * images.size(0)

        scheduler.step()
        train_loss = running_loss / max(len(train_ds), 1)
        val_loss, val_auc = evaluate_epoch(model, val_loader, criterion, device)
        history.append({"epoch": epoch, "train_loss": train_loss, "val_loss": val_loss, "val_macro_auc": val_auc})
        print(f"Epoch {epoch:02d} | train_loss={train_loss:.4f} | val_loss={val_loss:.4f} | val_macro_auc={val_auc:.4f}")

        if val_auc > best_auc:
            best_auc = val_auc
            epochs_no_improve = 0
            save_checkpoint(checkpoint_path, model, args.arch, epoch, val_auc, SUPPORTED_CLASSES)
        else:
            epochs_no_improve += 1
            if epochs_no_improve >= args.patience:
                print(f"Early stopping triggered at epoch {epoch}.")
                break

    (args.output_dir / "training_history.json").write_text(json.dumps(history, indent=2))
    print(f"Training complete. Best validation macro ROC-AUC: {best_auc:.4f}. Saved checkpoint: {checkpoint_path}")
    print(f"Run independent evaluation next: python3 ml/evaluate.py --checkpoint {checkpoint_path} --test-csv {test_manifest_path}")


if __name__ == "__main__":
    main()
