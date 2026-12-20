import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Cpu,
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
import { MedicalDisclaimer } from '../components/MedicalDisclaimer';
import { formatTimestamp } from '../lib/api';
import {
  SUPPORTED_CONDITIONS,
  type DashboardStats,
  type ModelStatus,
  type PageId,
  type ScanRecord,
  type User,
} from '../types/medscan';

interface DashboardPageProps {
  user: User | null;
  stats: DashboardStats | null;
  recentScans: ScanRecord[];
  modelStatus: ModelStatus | null;
  loading: boolean;
  onNavigate: (page: PageId) => void;
  onSelectScan: (scan: ScanRecord) => void;
}

const DEFAULT_DISTRIBUTION = SUPPORTED_CONDITIONS.map((c) => ({
  condition: c.name,
  shortLabel: c.code,
  count: 0,
}));

export function DashboardPage({
  user,
  stats,
  recentScans,
  modelStatus,
  loading,
  onNavigate,
  onSelectScan,
}: DashboardPageProps) {
  const totalScans = stats?.total_scans ?? 0;
  const normalCount = stats?.normal_count ?? 0;
  const abnormalCount = stats?.abnormal_count ?? 0;
  const pendingCount = stats?.pending_model_count ?? 0;
  const distribution = stats?.class_distribution ?? DEFAULT_DISTRIBUTION;
  const activity = stats?.upload_activity ?? [];
  const hasAnyPredictedClass = distribution.some((d) => d.count > 0);
  const modelReady = Boolean(modelStatus?.configured);

  return (
    <div className="space-y-6">
      {/* Architectural header banner */}
      <section className="relative rounded-xl overflow-hidden bg-[#0B192C] border border-slate-200/80 min-h-[208px] flex items-center">
        <img
          src="/src/assets/images/medscan_hero_radiology_1797794741007.jpg"
          alt="Academic medical imaging laboratory workstation"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#06101E]/95 via-[#0B192C]/85 to-[#0B192C]/40"
          aria-hidden="true"
        />
        <div className="relative z-10 p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6 w-full">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-cyan-300">
              Chest Radiograph Analysis · Educational Research Prototype
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-2 tracking-tight [text-wrap:balance]">
              MedScan AI Thoracic Screening Workspace
            </h1>
            <p className="text-sm text-slate-300 mt-2 leading-relaxed max-w-xl">
              Upload PNG or JPEG chest X-rays for strict format validation, SQLite study logging,
              and DenseNet121 or EfficientNet inference with Grad-CAM explainability when model
              weights are configured.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(user ? 'upload' : 'auth')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#06101E] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              {user ? 'Upload X-Ray' : 'Sign In to Upload'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('model')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-white/25 hover:bg-white/10 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              Model Setup
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Model Configuration / Active Engine Notice */}
      <div
        className={`rounded-xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white ${
          modelReady ? 'border-cyan-200' : 'border-amber-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className={`w-5 h-5 shrink-0 mt-0.5 ${modelReady ? 'text-cyan-700' : 'text-amber-600'}`}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {modelReady
                ? 'Chest Radiograph Screening Ready'
                : 'Screening Unavailable'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed max-w-3xl">
              {modelStatus?.message ||
                'Upload a de-identified chest X-ray for structured anatomical review across five thoracic conditions.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('model')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-700 hover:text-cyan-800 whitespace-nowrap shrink-0"
        >
          <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
          About Model
        </button>
      </div>

      {/* 4-column KPI strip */}
      <section aria-label="Scan summary statistics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Scans Performed</p>
          <p className="font-display text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
            {loading ? '—' : totalScans}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {user ? 'Validated studies stored in SQLite' : 'Sign in to track personal studies'}
          </p>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Normal Scans</p>
          <p className="font-display text-3xl font-semibold text-emerald-700 mt-2 tabular-nums">
            {loading ? '—' : normalCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            No acute findings noted
          </p>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Abnormal Scans</p>
          <p className="font-display text-3xl font-semibold text-red-700 mt-2 tabular-nums">
            {loading ? '—' : abnormalCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Flagged for radiologist follow-up
          </p>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Pending Model Inference</p>
          <p className="font-display text-3xl font-semibold text-amber-700 mt-2 tabular-nums">
            {loading ? '—' : pendingCount}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Validated uploads awaiting weights
          </p>
        </div>
      </section>

      {/* Analytics charts */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Disease Detection Statistics
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {hasAnyPredictedClass
                  ? 'Distribution of screened thoracic conditions'
                  : 'No screening findings recorded yet'}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0">
              5 classes
            </span>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={distribution}
                margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #CBD5E1',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" name="Classified scans" fill="#0891B2" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Upload Activity
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Validated chest radiographs uploaded over the last 7 days
              </p>
            </div>
          </div>

          <div className="h-[240px] w-full">
            {user && activity.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activity}
                  margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    contentStyle={{
                      borderRadius: 8,
                      border: '1px solid #CBD5E1',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="uploads" name="Uploads" fill="#0B192C" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 border border-dashed border-slate-200 rounded-lg bg-slate-50/60">
                <p className="text-sm font-medium text-slate-700">
                  {user ? 'No uploads logged in the past week' : 'Sign in to view account activity'}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-xs">
                  {user
                    ? 'Validated chest X-rays saved to your history will appear here.'
                    : 'Activity charts reflect only your authenticated private scan records.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Scan History */}
      <section className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recent Scan History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest uploaded chest radiograph records for your account
            </p>
          </div>
          {user && recentScans.length > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-700 hover:text-cyan-800 whitespace-nowrap"
            >
              View all
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {!user ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              Authentication required to access scan records
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Create a researcher account or sign in to upload X-rays, validate image integrity,
              and review your private SQLite scan history.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('auth')}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-xs font-medium transition-colors"
            >
              Open Login / Register
            </button>
          </div>
        ) : recentScans.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">No scans uploaded yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Upload your first PNG, JPG, or JPEG chest X-ray to run format validation, resolution
              checks, and prepare the study for deep learning analysis.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-medium transition-colors"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload First X-Ray
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">File</th>
                  <th className="py-2.5 px-4">Uploaded</th>
                  <th className="py-2.5 px-4">Resolution</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Predicted Class</th>
                  <th className="py-2.5 px-4 text-right">Confidence</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {recentScans.slice(0, 5).map((scan) => (
                  <tr key={scan.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5 font-medium text-slate-900 max-w-[220px] truncate">
                      {scan.original_filename}
                    </td>
                    <td className="py-3 px-4 text-slate-500 font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatTimestamp(scan.created_at)}
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-mono text-xs tabular-nums whitespace-nowrap">
                      {scan.width}×{scan.height}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                      <span
                        className={
                          scan.analysis_status === 'MODEL_NOT_CONFIGURED'
                            ? 'text-amber-700'
                            : scan.abnormality_category === 'Normal'
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }
                      >
                        {scan.analysis_status === 'MODEL_NOT_CONFIGURED'
                          ? 'Model Not Configured'
                          : scan.analysis_status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {scan.predicted_class ?? 'Awaiting model'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                      {scan.confidence !== null ? `${(scan.confidence * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectScan(scan)}
                        className="text-xs font-semibold text-cyan-700 hover:text-cyan-800"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <MedicalDisclaimer />
    </div>
  );
}
