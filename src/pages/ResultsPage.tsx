import { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  History,
  Loader2,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AuthenticatedImage } from '../components/AuthenticatedImage';
import { MedicalDisclaimer } from '../components/MedicalDisclaimer';
import { formatBytes, formatTimestamp } from '../lib/api';
import {
  SUPPORTED_CONDITIONS,
  type ModelStatus,
  type PageId,
  type ScanRecord,
} from '../types/medscan';

interface ResultsPageProps {
  scan: ScanRecord | null;
  token: string | null;
  modelStatus: ModelStatus | null;
  onNavigate: (page: PageId) => void;
  onDeleteScan: (scanId: string) => Promise<void>;
  onReanalyzeScan: (scanId: string) => Promise<void>;
}

type ViewerTab = 'original' | 'heatmap' | 'overlay';

export function ResultsPage({
  scan,
  token,
  modelStatus,
  onNavigate,
  onDeleteScan,
  onReanalyzeScan,
}: ResultsPageProps) {
  const [viewerTab, setViewerTab] = useState<ViewerTab>('original');
  const [contrast, setContrast] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [invert, setInvert] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeError, setReanalyzeError] = useState<string | null>(null);

  if (!scan) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Analysis Results
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Review chest X-ray findings, relative condition likelihood, and radiographic
            observations.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center max-w-2xl">
          <p className="text-sm font-medium text-slate-800">No scan selected</p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
            Select a record from Scan History or upload a new chest X-ray to inspect its medical
            screening report.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-medium transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload X-Ray
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              Browse History
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isNotConfigured = scan.analysis_status === 'MODEL_NOT_CONFIGURED';
  const isInvalidImage = scan.analysis_status === 'INVALID_IMAGE';
  const isUncertain = scan.analysis_status === 'UNCERTAIN';
  const hasProbabilities = Boolean(scan.probabilities);

  const probabilityRows = SUPPORTED_CONDITIONS.map((cond) => {
    const prob = scan.probabilities ? scan.probabilities[cond.name] : null;
    return {
      condition: cond.name,
      shortLabel: cond.code,
      probability: prob !== null && prob !== undefined ? Number((prob * 100).toFixed(1)) : 0,
    };
  });

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteScan(scan.id);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleReanalyze = async () => {
    setReanalyzing(true);
    setReanalyzeError(null);
    try {
      await onReanalyzeScan(scan.id);
    } catch (err) {
      setReanalyzeError(err instanceof Error ? err.message : 'Unable to complete screening.');
    } finally {
      setReanalyzing(false);
    }
  };

  const activeImageSrc =
    viewerTab === 'heatmap' && scan.heatmap_url
      ? scan.heatmap_url
      : viewerTab === 'overlay' && scan.overlay_url
        ? scan.overlay_url
        : scan.image_url;

  const statusText = isNotConfigured
    ? 'Pending Screening'
    : isInvalidImage
      ? 'Not a Chest X-ray'
      : isUncertain
        ? 'Uncertain — Review Needed'
        : scan.abnormality_category === 'Normal'
          ? 'No Acute Findings Noted'
          : 'Abnormalities Flagged';

  const statusClass =
    isNotConfigured || isUncertain
      ? 'text-amber-700'
      : isInvalidImage
        ? 'text-red-700'
        : scan.abnormality_category === 'Normal'
          ? 'text-emerald-700'
          : 'text-red-700';

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 font-mono">
            Study ID {scan.id.slice(0, 8)} · {formatTimestamp(scan.created_at)}
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight mt-1 truncate">
            {scan.original_filename}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {modelStatus?.configured ? (
            <button
              type="button"
              disabled={reanalyzing}
              onClick={handleReanalyze}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-400 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {reanalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {reanalyzing
                ? 'Screening...'
                : isNotConfigured
                  ? 'Run Screening Now'
                  : 'Re-run Screening'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Analyze Another
          </button>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 hover:border-red-300 hover:text-red-700 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Delete Record
            </button>
          ) : (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-2 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {reanalyzeError ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {reanalyzeError}
        </div>
      ) : null}

      {/* Contextual clinical status banner */}
      {isNotConfigured ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-amber-950">
              Screening Pending for This Radiograph
            </h2>
            <p className="text-xs text-amber-950/85 leading-relaxed max-w-3xl">
              {modelStatus?.configured
                ? 'Click "Run Screening Now" to generate structured radiographic observations for this stored chest X-ray.'
                : 'Automated screening is currently unavailable. Your chest X-ray image is saved safely for radiologist review.'}
            </p>
          </div>
        </div>
      ) : isInvalidImage ? (
        <div className="rounded-xl border border-red-200 bg-red-50/80 p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-950">
              Uploaded Image Could Not Be Verified as a Chest X-Ray
            </h2>
            <p className="text-xs text-red-900 leading-relaxed">
              {scan.findings?.rejection_reason ||
                'Please upload a valid PA, AP, or lateral chest radiograph.'}
            </p>
          </div>
        </div>
      ) : isUncertain ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-amber-950">
              Elevated Uncertainty — Radiologist Review Recommended
            </h2>
            <p className="text-xs text-amber-950/85 leading-relaxed">
              {scan.findings?.uncertainty_notes ||
                'Image quality or overlapping thoracic features limit automated screening certainty. Please consult a board-certified radiologist.'}
            </p>
          </div>
        </div>
      ) : null}

      {/* Main 2-column radiograph + medical summary layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* X-Ray Viewer */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="X-ray visualization mode"
              className="inline-flex items-center p-1 rounded-lg bg-slate-100"
            >
              {(
                [
                  { id: 'original', label: 'Original X-Ray' },
                  { id: 'heatmap', label: 'Attention Map' },
                  { id: 'overlay', label: 'Overlay' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={viewerTab === tab.id}
                  onClick={() => setViewerTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    viewerTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setBrightness(100);
                setContrast(100);
                setInvert(false);
              }}
              className="text-xs text-cyan-700 hover:text-cyan-800 font-medium whitespace-nowrap"
            >
              Reset view
            </button>
          </div>

          <div className="bg-[#06101E] h-[420px] flex items-center justify-center p-4 relative">
            {viewerTab !== 'original' && !scan.gradcam_available ? (
              <div className="text-center max-w-sm px-6 space-y-2.5">
                <Eye className="w-7 h-7 text-slate-500 mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-200">
                  Regional attention map not available for this study
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Review the original chest radiograph alongside the structured anatomical
                  observations below. Heatmaps are never estimated or drawn synthetically.
                </p>
              </div>
            ) : (
              <div
                className="w-full h-full flex items-center justify-center"
                style={{
                  filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                    invert ? 'invert(1)' : ''
                  }`,
                }}
              >
                <AuthenticatedImage
                  src={activeImageSrc}
                  token={token}
                  alt={`${viewerTab} view of ${scan.original_filename}`}
                  className="max-h-full max-w-full object-contain rounded"
                />
              </div>
            )}
          </div>

          {/* Display windowing controls */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3">
                <label htmlFor="viewer-brightness" className="text-slate-600 font-medium">
                  Brightness
                </label>
                <input
                  id="viewer-brightness"
                  type="range"
                  min={50}
                  max={160}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-24 accent-cyan-600"
                />
                <span className="font-mono tabular-nums text-slate-500 w-9">{brightness}%</span>
              </div>

              <div className="flex items-center gap-3">
                <label htmlFor="viewer-contrast" className="text-slate-600 font-medium">
                  Contrast
                </label>
                <input
                  id="viewer-contrast"
                  type="range"
                  min={50}
                  max={180}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-24 accent-cyan-600"
                />
                <span className="font-mono tabular-nums text-slate-500 w-9">{contrast}%</span>
              </div>

              <button
                type="button"
                onClick={() => setInvert((prev) => !prev)}
                className={`px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                  invert
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {invert ? 'Inverted' : 'Invert Grayscale'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Windowing controls adjust local display contrast only and do not alter the original
              stored radiograph.
            </p>
          </div>
        </div>

        {/* Pure medical summary & likelihood chart */}
        <div className="xl:col-span-5 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Clinical Screening Summary
              </h2>
              <span className={`text-xs font-semibold ${statusClass}`}>{statusText}</span>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500">Primary Finding</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {scan.predicted_class ?? 'Pending screening'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500">Relative Likelihood</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {scan.confidence !== null ? `${(scan.confidence * 100).toFixed(1)}%` : '—'}
                </dd>
              </div>
              {scan.findings ? (
                <>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Estimated Projection</dt>
                    <dd className="text-xs font-semibold text-slate-800">
                      {scan.findings.projection_estimate}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Image Quality</dt>
                    <dd className="text-xs font-semibold text-slate-800">
                      {scan.findings.image_quality}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Uncertainty Level</dt>
                    <dd
                      className={`text-xs font-semibold ${
                        scan.findings.uncertainty_level === 'High'
                          ? 'text-amber-700'
                          : scan.findings.uncertainty_level === 'Low'
                            ? 'text-emerald-700'
                            : 'text-slate-800'
                      }`}
                    >
                      {scan.findings.uncertainty_level}
                    </dd>
                  </div>
                </>
              ) : null}
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500">Radiologist Review</dt>
                <dd className="text-xs font-semibold text-slate-800">Recommended</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Condition Likelihood Distribution
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">
              {!hasProbabilities
                ? isInvalidImage
                  ? 'No likelihood scores recorded for non-radiograph images.'
                  : 'Scores appear here once screening is complete.'
                : 'Estimated relative likelihood across supported thoracic conditions (non-diagnostic)'}
            </p>

            {!hasProbabilities ? (
              <ul className="divide-y divide-slate-100 text-xs">
                {SUPPORTED_CONDITIONS.map((c) => (
                  <li key={c.name} className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-700 font-medium">{c.name}</span>
                    <span className="font-mono text-slate-400">—</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={probabilityRows}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 20, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortLabel"
                      width={88}
                      tick={{ fill: '#334155', fontSize: 11 }}
                    />
                    <Tooltip
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, 'Relative likelihood']}
                      contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
                    />
                    <Bar dataKey="probability" fill="#0891B2" radius={[0, 4, 4, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Radiograph Study Metadata
            </h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div>
                <dt className="text-slate-500">Image Format</dt>
                <dd className="font-mono text-slate-800 mt-0.5">{scan.mime_type}</dd>
              </div>
              <div>
                <dt className="text-slate-500">File Size</dt>
                <dd className="font-mono text-slate-800 mt-0.5 tabular-nums">
                  {formatBytes(scan.file_size_bytes)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Resolution</dt>
                <dd className="font-mono text-slate-800 mt-0.5 tabular-nums">
                  {scan.width}×{scan.height} px
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Channels</dt>
                <dd className="font-mono text-slate-800 mt-0.5 tabular-nums">
                  {scan.color_channels} ch
                </dd>
              </div>
              {scan.study_note ? (
                <div className="col-span-2">
                  <dt className="text-slate-500">Study Note</dt>
                  <dd className="text-slate-700 mt-0.5">{scan.study_note}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </div>

      {/* Structured radiographic observations */}
      {scan.findings && scan.findings.is_chest_xray ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Anatomical Radiographic Observations
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Educational summary of visible thoracic structures — not a confirmed diagnosis
            </p>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">{scan.findings.summary}</p>

          <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-2">
            <div>
              <dt className="text-xs font-semibold text-slate-900">Lung Fields</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.observations.lung_fields}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-900">Cardiac Silhouette</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.observations.cardiac_silhouette}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-900">Costophrenic Angles</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.observations.costophrenic_angles}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-900">Mediastinum</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.observations.mediastinum}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-900">Pleural Space</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.observations.pleural_space}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-900">Uncertainty & Limitations</dt>
              <dd className="text-xs text-slate-600 mt-1 leading-relaxed">
                {scan.findings.uncertainty_notes}
              </dd>
            </div>
          </dl>

          <div className="pt-4 border-t border-slate-100 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">Recommended Next Step: </span>
            {scan.findings.recommended_action}
          </div>
        </section>
      ) : null}

      <MedicalDisclaimer />
    </div>
  );
}
