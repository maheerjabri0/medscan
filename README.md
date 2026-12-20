# MedScan AI — X-Ray Disease Detection System

> **Important Medical Disclaimer:** MedScan AI is an **educational and research prototype**, not a clinically validated diagnostic system. Never present predictions or attention heatmaps as confirmed medical diagnoses. Always communicate uncertainty and refer chest radiographs to a qualified radiologist.

MedScan AI is a full-stack medical imaging web application and reproducible deep learning pipeline designed for educational research across five chest X-ray classes:

- Normal Chest X-ray
- Pneumonia
- Tuberculosis (TB)
- Cardiomegaly
- Pleural Effusion

When no trained PyTorch model checkpoint is loaded, MedScan AI **never fabricates predictions, random confidence scores, or fake heatmaps**. Instead, it validates and stores uploaded radiographs safely with status `MODEL_NOT_CONFIGURED` and provides instructions to train or load a real DenseNet121 or EfficientNet checkpoint.

---

## Project Structure

```text
medscan-ai/
├── backend/
│   ├── __init__.py
│   ├── main.py              # FastAPI REST API + PyTorch inference & Grad-CAM routes
│   ├── database.py          # SQLite schema (users, scans, user_settings)
│   ├── security.py          # scrypt hashing, HMAC bearer tokens, Pillow validation
│   └── requirements.txt
├── ml/
│   ├── __init__.py
│   ├── config.py            # Classes, tensor size (224x224), uncertainty thresholds
│   ├── dataset.py           # Manifest loader, patient-level GroupShuffleSplit, transforms
│   ├── model.py             # DenseNet121 / EfficientNet-B0 / EfficientNet-B2 builder
│   ├── train.py             # Transfer learning training loop with class-imbalance handling
│   ├── evaluate.py          # Confusion matrix, precision, recall, F1, ROC-AUC reporting
│   ├── gradcam.py           # Grad-CAM activation/gradient hooks & overlay export
│   ├── inference.py         # Honest inference engine (MODEL_NOT_CONFIGURED fallback)
│   └── requirements.txt
├── src/
│   ├── components/          # Sidebar, MedicalDisclaimer, AuthenticatedImage
│   ├── lib/                 # Typed API client (in-memory Bearer auth)
│   ├── pages/               # Dashboard, Upload, Analysis, Results, History, About, Settings, Auth
│   ├── types/               # Shared TypeScript interfaces
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── server.ts                # Hosted Node/Express + SQLite preview bridge mirroring FastAPI
├── .env.example
├── package.json
└── README.md
```

---

## Local Setup & Running

### Option A: Quick Start (Frontend + Express/SQLite Bridge)

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000`. All 8 pages (Login/Register, Dashboard, Upload X-Ray, AI Analysis, Analysis Results, Scan History, About Model, Settings) are immediately functional with real SQLite persistence, scrypt password hashing, strict PNG/JPEG magic-byte and dimension validation, SHA-256 hashing, and honest `MODEL_NOT_CONFIGURED` responses.

### Option B: Full Python Stack (FastAPI + PyTorch + Grad-CAM)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt -r ml/requirements.txt

# Run FastAPI backend (shares the same SQLite schema at data/medscan.db)
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

To point the Vite frontend directly to FastAPI, set in `.env`:

```env
VITE_API_BASE_URL="http://localhost:8000"
ALLOWED_ORIGIN="http://localhost:3000"
```

---

## Dataset Preparation

Use publicly available, appropriately licensed datasets such as:

1. **RSNA Pneumonia Detection Dataset** (DICOM images with pneumonia labels and patient IDs)
2. **CheXpert Dataset** (Chest radiographs with Cardiomegaly, Pleural Effusion, Pneumonia, and No Finding labels)
3. Any appropriately licensed **Tuberculosis (TB)** chest X-ray screening dataset (e.g., Montgomery / Shenzhen public sets)

Prepare a single unified manifest CSV (`datasets/manifest.csv`) with columns:

```csv
image_path,patient_id,label
rsna/0001.dcm,patient_1001,Pneumonia
chexpert/0002.jpg,patient_2042,Cardiomegaly
chexpert/0003.jpg,patient_2042,Pleural Effusion
tb/0004.png,patient_3009,Tuberculosis (TB)
normal/0005.png,patient_4110,Normal Chest X-ray
```

`ml/dataset.py` enforces **patient-level `GroupShuffleSplit`** keyed on `patient_id` with assertions guaranteeing zero patient overlap between training (70%), validation (15%), and held-out test (15%) splits.

---

## Model Training & Independent Evaluation

```bash
# Train DenseNet121 (also supports efficientnet_b0 and efficientnet_b2)
python3 ml/train.py \
  --manifest datasets/manifest.csv \
  --data-dir datasets \
  --arch densenet121 \
  --epochs 25 \
  --batch-size 16

# Evaluate strictly on the saved independent test split
python3 ml/evaluate.py \
  --checkpoint ml/weights/medscan_densenet121.pt \
  --test-csv ml/weights/held_out_test_split.csv \
  --output-dir ml/reports
```

Evaluation writes `ml/reports/evaluation_metrics.json` (macro ROC-AUC, per-class ROC-AUC, precision, recall, F1-score, and confusion matrix array) and `ml/reports/confusion_matrix.png`. Do not claim model accuracy before running `ml/evaluate.py` on an independent held-out test dataset.

---

## API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Service, SQLite, and model status health check |
| `GET` | `/api/model-status` | Public | Checkpoint availability, architecture, and setup steps |
| `POST` | `/api/auth/register` | Public | Create user account (scrypt password hash) |
| `POST` | `/api/auth/login` | Public | Issue signed HMAC Bearer session token |
| `GET` | `/api/auth/me` | Bearer | Current authenticated researcher profile |
| `POST` | `/api/analyze` | Bearer | Multipart PNG/JPG/JPEG validation, storage, and inference |
| `GET` | `/api/history` | Bearer | List scans belonging to the signed-in user |
| `GET` | `/api/history/{id}` | Bearer | Fetch single scan record |
| `DELETE` | `/api/history/{id}` | Bearer | Delete scan record and stored image/Grad-CAM files |
| `GET` | `/api/uploads/{id}` | Bearer | Authenticated private radiograph retrieval |
| `GET` | `/api/gradcam/{id}/{variant}` | Bearer | Authenticated Grad-CAM heatmap or overlay PNG (FastAPI) |
| `PATCH` | `/api/settings` | Bearer | Persist privacy consent and overlay preferences |

---

## Security & Privacy Safeguards

- Strict server-side upload validation: MIME type, magic-byte inspection (`PNG` / `JPEG`), resolution bounds (`128×128` to `8192×8192`), and size limit (`10 MB` default).
- Path-traversal-safe storage under `data/uploads/` using generated UUID filenames; medical images are never served as public static files.
- Salted `scrypt` password hashing with constant-time comparison and per-account SQLite isolation on every query (`WHERE user_id = ?`).
- Session tokens are held strictly in memory (not stored in `localStorage` or `sessionStorage`).
- Uploaded images are **never** used for training by default (explicit opt-in setting defaults to `false`).
