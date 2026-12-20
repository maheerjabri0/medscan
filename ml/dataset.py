"""Chest X-ray dataset loading, patient-level splitting, augmentation, and class balancing."""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import numpy as np
import pandas as pd
from PIL import Image
from sklearn.model_selection import GroupShuffleSplit
import torch
from torch.utils.data import Dataset, WeightedRandomSampler
from torchvision import transforms

from ml.config import IMAGE_SIZE, IMAGENET_MEAN, IMAGENET_STD, SUPPORTED_CLASSES


def get_transforms(is_train: bool = False) -> transforms.Compose:
    """Medical-safe transforms preserving thoracic anatomy (lung apices & costophrenic angles)."""
    if is_train:
        return transforms.Compose(
            [
                transforms.Resize(IMAGE_SIZE),
                transforms.RandomHorizontalFlip(p=0.5),
                transforms.RandomAffine(degrees=7, translate=(0.04, 0.04), scale=(0.95, 1.05)),
                transforms.ColorJitter(brightness=0.12, contrast=0.12),
                transforms.ToTensor(),
                transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
            ]
        )
    return transforms.Compose(
        [
            transforms.Resize(IMAGE_SIZE),
            transforms.ToTensor(),
            transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
        ]
    )


class ChestXRayDataset(Dataset):
    """Generic manifest-driven chest X-ray dataset supporting PNG, JPG, and DICOM."""

    def __init__(self, df: pd.DataFrame, transform: transforms.Compose | None = None) -> None:
        self.df = df.reset_index(drop=True)
        self.transform = transform or get_transforms(is_train=False)

    def __len__(self) -> int:
        return len(self.df)

    def __getitem__(self, idx: int) -> Tuple[torch.Tensor, int]:
        row = self.df.iloc[idx]
        img_path = Path(row["image_path"])

        if img_path.suffix.lower() == ".dcm":
            import pydicom

            dcm = pydicom.dcmread(str(img_path))
            arr = dcm.pixel_array.astype(np.float32)
            arr -= arr.min()
            if arr.max() > 0:
                arr /= arr.max()
            img = Image.fromarray((arr * 255).astype(np.uint8)).convert("RGB")
        else:
            with Image.open(img_path) as raw:
                img = raw.convert("RGB")

        tensor = self.transform(img)
        label = int(row["label_idx"])
        return tensor, label


def load_manifest(csv_path: Path, data_dir: Path) -> pd.DataFrame:
    """Load unified CSV manifest with columns: image_path, patient_id, label.

    For RSNA Pneumonia or CheXpert datasets, prepare a unified CSV mapping each image
    to its anonymous patient_id (for leakage-free splitting) and target label in SUPPORTED_CLASSES.
    """
    df = pd.read_csv(csv_path)
    required = {"image_path", "patient_id", "label"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"Manifest missing required columns: {sorted(missing)}")

    class_to_idx = {name: i for i, name in enumerate(SUPPORTED_CLASSES)}
    df = df[df["label"].isin(class_to_idx)].copy()
    df["label_idx"] = df["label"].map(class_to_idx)
    df["image_path"] = df["image_path"].apply(lambda p: str((data_dir / p).resolve()))
    df = df[df["image_path"].apply(lambda p: Path(p).exists())].reset_index(drop=True)
    if df.empty:
        raise ValueError("No valid image files found matching the manifest.")
    return df


def patient_level_split(
    df: pd.DataFrame,
    val_size: float = 0.15,
    test_size: float = 0.15,
    seed: int = 42,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split train/val/test strictly by patient_id to prevent patient-level data leakage."""
    groups = df["patient_id"].astype(str)
    gss_test = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=seed)
    train_val_idx, test_idx = next(gss_test.split(df, df["label_idx"], groups=groups))
    train_val_df = df.iloc[train_val_idx].reset_index(drop=True)
    test_df = df.iloc[test_idx].reset_index(drop=True)

    adjusted_val = val_size / (1.0 - test_size)
    gss_val = GroupShuffleSplit(n_splits=1, test_size=adjusted_val, random_state=seed)
    train_idx, val_idx = next(
        gss_val.split(train_val_df, train_val_df["label_idx"], groups=train_val_df["patient_id"].astype(str))
    )
    train_df = train_val_df.iloc[train_idx].reset_index(drop=True)
    val_df = train_val_df.iloc[val_idx].reset_index(drop=True)

    # Assert zero patient overlap across splits
    assert set(train_df["patient_id"]).isdisjoint(set(val_df["patient_id"])), "Patient leakage: train/val"
    assert set(train_df["patient_id"]).isdisjoint(set(test_df["patient_id"])), "Patient leakage: train/test"
    assert set(val_df["patient_id"]).isdisjoint(set(test_df["patient_id"])), "Patient leakage: val/test"

    return train_df, val_df, test_df


def build_class_weights(df: pd.DataFrame, num_classes: int = len(SUPPORTED_CLASSES)) -> torch.Tensor:
    counts = np.bincount(df["label_idx"].values, minlength=num_classes).astype(np.float32)
    counts = np.maximum(counts, 1.0)
    weights = counts.sum() / (num_classes * counts)
    return torch.tensor(weights, dtype=torch.float32)


def build_weighted_sampler(df: pd.DataFrame, num_classes: int = len(SUPPORTED_CLASSES)) -> WeightedRandomSampler:
    counts = np.bincount(df["label_idx"].values, minlength=num_classes).astype(np.float32)
    counts = np.maximum(counts, 1.0)
    sample_weights = 1.0 / counts[df["label_idx"].values]
    return WeightedRandomSampler(
        weights=torch.as_tensor(sample_weights, dtype=torch.double),
        num_samples=len(sample_weights),
        replacement=True,
    )
