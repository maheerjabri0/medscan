import { useMemo, useState } from 'react';
import { Lock, Search, Trash2, Upload } from 'lucide-react';
import { MedicalDisclaimer } from '../components/MedicalDisclaimer';
import { formatBytes, formatTimestamp } from '../lib/api';
import type { PageId, ScanRecord, User } from '../types/medscan';

interface HistoryPageProps {
  user: User | null;
  scans: ScanRecord[];
  loading: boolean;
  onNavigate: (page: PageId) => void;
  onSelectScan: (scan: ScanRecord) => void;
  onDeleteScan: (scanId: string) => Promise<void>;
}

type StatusFilter = 'all' | 'pending' | 'normal' | 'abnormal';

export function HistoryPage({
  user,
  scans,
  loading,
  onNavigate,
  onSelectScan,
  onDeleteScan,
}: HistoryPageProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredScans = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scans.filter((scan) => {
      if (filter === 'pending' && scan.analysis_status !== 'MODEL_NOT_CONFIGURED') return false;
      if (filter === 'normal' && scan.abnormality_category !== 'Normal') return false;
      if (filter === 'abnormal' && scan.abnormality_category !== 'Abnormal') return false;
      if (!q) return true;
      return (
        scan.original_filename.toLowerCase().includes(q) ||
        (scan.predicted_class || '').toLowerCase().includes(q) ||
        scan.study_note.toLowerCase().includes(q) ||
        scan.id.toLowerCase().includes(q)
      );
    });
  }, [scans, query, filter]);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteScan(id);
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  if (!user) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Scan History
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Review, inspect, and manage previously uploaded chest X-ray records.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center max-w-2xl">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-slate-900 mt-4">
            Sign in to view your scan history
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
            Each researcher account maintains isolated scan records and stored radiograph files.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="mt-5 px-5 py-2.5 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-sm font-medium transition-colors"
          >
            Login / Register
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Scan History
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {scans.length} {scans.length === 1 ? 'record' : 'records'} saved in SQLite for{' '}
            {user.full_name}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          New Upload
        </button>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative w-full md:max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search filename, class, or study note..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter scans by status"
          className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 self-start overflow-x-auto"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending Model' },
              { id: 'normal', label: 'Normal' },
              { id: 'abnormal', label: 'Abnormal' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filter === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 rounded bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredScans.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">
              {scans.length === 0 ? 'No scans recorded yet' : 'No records match your current filter'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {scans.length === 0
                ? 'Upload a PNG, JPG, or JPEG chest radiograph to create your first record.'
                : 'Try clearing your search term or selecting a different status filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">File</th>
                  <th className="py-2.5 px-4">Date & Time</th>
                  <th className="py-2.5 px-4">Resolution</th>
                  <th className="py-2.5 px-4">Size</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Predicted Class</th>
                  <th className="py-2.5 px-4 text-right">Confidence</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filteredScans.map((scan) => (
                  <tr key={scan.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onSelectScan(scan)}
                        className="font-medium text-slate-900 hover:text-cyan-700 text-left max-w-[240px] truncate block"
                      >
                        {scan.original_filename}
                      </button>
                      {scan.study_note ? (
                        <p className="text-[11px] text-slate-500 truncate max-w-[240px]">
                          {scan.study_note}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTimestamp(scan.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {scan.width}×{scan.height}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatBytes(scan.file_size_bytes)}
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
                      {confirmId === scan.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingId === scan.id}
                            onClick={() => handleConfirmDelete(scan.id)}
                            className="text-xs font-semibold text-red-700 hover:text-red-800"
                          >
                            {deletingId === scan.id ? 'Removing...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="text-xs text-slate-500 hover:text-slate-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onSelectScan(scan)}
                            className="text-xs font-semibold text-cyan-700 hover:text-cyan-800"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(scan.id)}
                            aria-label={`Delete ${scan.original_filename}`}
                            className="text-slate-400 hover:text-red-600 p-1 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <MedicalDisclaimer compact />
    </div>
  );
}
