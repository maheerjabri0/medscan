import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { MedicalDisclaimer } from '../components/MedicalDisclaimer';
import { SUPPORTED_CONDITIONS, type ModelStatus } from '../types/medscan';

interface AboutModelPageProps {
  modelStatus: ModelStatus | null;
}

const FOLDER_STRUCTURE = `medscan-ai/
├── backend/
│   ├── main.py              # FastAPI REST API + PyTorch inference bridge
│   ├── database.py          # SQLite schema (users, scans, user_settings)
│   ├── security.py          # scrypt hashing, HMAC bearer tokens, Pillow validation
│   └── requirements.txt
├── ml/
│   ├── config.py            # Classes, image size (224x224), uncertainty thresholds
│   ├── dataset.py           # Patient-level GroupShuffleSplit & medical-safe transforms
│   ├── model.py             # DenseNet121 / EfficientNet-B0 / B2 transfer learning
│   ├── train.py             # AdamW, class-weighted loss, cosine LR, early stopping
│   ├── evaluate.py          # Confusion matrix, precision, recall, F1, macro ROC-AUC
│   ├── gradcam.py           # Grad-CAM hooks & heatmap/overlay generation
│   ├── inference.py         # Honest inference (MODEL_NOT_CONFIGURED when absent)
│   └── requirements.txt
├── src/                     # React + Vite + TypeScript + Tailwind frontend
├── server.ts                # Hosted Express + SQLite preview bridge
└── README.md`;

const TRAIN_COMMANDS = `python3 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt -r ml/requirements.txt

# 1. Train DenseNet121 on a unified RSNA / CheXpert manifest CSV
python3 ml/train.py \\
  --manifest datasets/manifest.csv \\
  --data-dir datasets \\
  --arch densenet121 \\
  --epochs 25 \\
  --batch-size 16

# 2. Evaluate strictly on the saved held-out patient-level test split
python3 ml/evaluate.py \\
  --checkpoint ml/weights/medscan_densenet121.pt \\
  --test-csv ml/weights/held_out_test_split.csv

# 3. Start the FastAPI backend with real PyTorch & Grad-CAM inference
uvicorn backend.main:app --host 0.0.0.0 --port 8000`;

export function AboutModelPage({ modelStatus }: AboutModelPageProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(TRAIN_COMMANDS);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          About the Model & Training Pipeline
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Architecture, public dataset preparation, leakage prevention, evaluation standards, and
          local deployment guide.
        </p>
      </div>

      {/* Hero split */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
          <p className="text-xs font-medium text-cyan-700">
            Transfer Learning · PyTorch Architecture
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight [text-wrap:balance]">
            DenseNet121 & EfficientNet thoracic radiograph classifiers
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
            MedScan AI separates its web interface from a reproducible PyTorch training and
            inference pipeline. No accuracy metrics are claimed prior to independent evaluation on a
            held-out patient-level test split.
          </p>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200 text-xs">
            <div>
              <dt className="text-slate-500">Runtime Status</dt>
              <dd
                className={`font-semibold mt-0.5 ${
                  modelStatus?.configured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {modelStatus?.configured ? 'Active' : 'Not Configured'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Default Backbone</dt>
              <dd className="font-mono font-medium text-slate-900 mt-0.5">
                {modelStatus?.architecture || 'densenet121'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Input Tensor</dt>
              <dd className="font-mono font-medium text-slate-900 mt-0.5 tabular-nums">
                224×224×3
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-5 bg-slate-50 border-t lg:border-t-0 lg:border-l border-slate-200 flex items-center justify-center p-4">
          <img
            src="/src/assets/images/medscan_model_diagram_1797794740406.jpg"
            alt="Isometric illustration of convolutional layers processing a chest radiograph"
            referrerPolicy="no-referrer"
            className="w-full max-w-[340px] aspect-square object-contain rounded-lg"
          />
        </div>
      </section>

      {/* Supported Classes */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Supported Classification Targets
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Five mutually configured output labels defined in{' '}
            <span className="font-mono">ml/config.py</span>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6">Class</th>
                <th className="py-2.5 px-6">Educational Description</th>
                <th className="py-2.5 px-6 text-right">Test ROC-AUC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {SUPPORTED_CONDITIONS.map((cond) => (
                <tr key={cond.name}>
                  <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                    {cond.name}
                  </td>
                  <td className="py-3 px-6 text-slate-600">{cond.summary}</td>
                  <td className="py-3 px-6 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                    Unmeasured
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dataset, Leakage & Evaluation methodology */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Datasets & Leakage Prevention
          </h2>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
            <li>
              Supports unified CSV manifests prepared from publicly available, appropriately
              licensed cohorts including the <strong className="text-slate-800">RSNA Pneumonia
              Detection Dataset</strong> and <strong className="text-slate-800">CheXpert
              Dataset</strong> (PNG, JPG, and DICOM inputs).
            </li>
            <li>
              Uses <span className="font-mono text-slate-800">GroupShuffleSplit</span> keyed on{' '}
              <span className="font-mono text-slate-800">patient_id</span> with assertions verifying
              zero patient overlap across train (70%), validation (15%), and test (15%) splits.
            </li>
            <li>
              Addresses class imbalance simultaneously with inverse-frequency{' '}
              <span className="font-mono text-slate-800">WeightedRandomSampler</span> and
              class-weighted cross-entropy loss.
            </li>
            <li>
              Applies medical-safe augmentations (horizontal flip, subtle affine rotation/shift,
              mild brightness/contrast jitter) to preserve lung apices and costophrenic angles.
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Evaluation Metrics & Explainability
          </h2>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
            <li>
              <span className="font-mono text-slate-800">ml/evaluate.py</span> reports independent
              test-set <strong className="text-slate-800">Confusion Matrix</strong>, per-class{' '}
              <strong className="text-slate-800">Precision, Recall, F1-score</strong>, and one-vs-rest{' '}
              <strong className="text-slate-800">ROC-AUC</strong>.
            </li>
            <li>
              Low-confidence and high-entropy outputs are automatically flagged as{' '}
              <span className="font-mono text-slate-800">UNCERTAIN</span> rather than presented
              assertively.
            </li>
            <li>
              Grad-CAM hooks capture gradients from{' '}
              <span className="font-mono text-slate-800">features.denseblock4</span> (DenseNet121)
              or <span className="font-mono text-slate-800">features[-1]</span> (EfficientNet).
            </li>
            <li>
              Heatmaps visualize neural network attention only and must never be interpreted as
              confirmed lesion segmentation or clinical localization.
            </li>
          </ul>
        </div>
      </section>

      {/* Training Commands & Folder Structure */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-[#0B192C] border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold text-white">
              Training, Evaluation & FastAPI Startup Commands
            </h2>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/20 hover:bg-white/10 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-cyan-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="text-xs font-mono text-cyan-200/95 bg-[#06101E] rounded-lg p-4 overflow-x-auto leading-relaxed">
            {TRAIN_COMMANDS}
          </pre>
        </div>

        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Project Folder Structure
          </h2>
          <pre className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-4 overflow-x-auto leading-relaxed">
            {FOLDER_STRUCTURE}
          </pre>
        </div>
      </section>

      <MedicalDisclaimer />
    </div>
  );
}
