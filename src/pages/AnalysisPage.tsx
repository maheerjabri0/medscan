import { CheckCircle2, Circle, Loader2, ShieldAlert, Upload } from 'lucide-react';
import type { PageId } from '../types/medscan';

export interface PipelineStep {
  label: string;
  detail: string;
  state: 'pending' | 'active' | 'done' | 'warning';
}

interface AnalysisPageProps {
  activeFileName: string | null;
  previewUrl: string | null;
  steps: PipelineStep[];
  error: string | null;
  running: boolean;
  onNavigate: (page: PageId) => void;
}

export function AnalysisPage({
  activeFileName,
  previewUrl,
  steps,
  error,
  running,
  onNavigate,
}: AnalysisPageProps) {
  if (!activeFileName && steps.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            AI Analysis Pipeline
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Step-by-step image validation, preprocessing, and model checkpoint verification.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center max-w-2xl">
          <p className="text-sm font-medium text-slate-800">No analysis currently running</p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
            Upload a chest radiograph to execute the validation and model inference pipeline.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-sm font-medium transition-colors"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            Upload X-Ray
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          {running ? 'Running AI Analysis Pipeline' : error ? 'Analysis Stopped' : 'Pipeline Complete'}
        </h1>
        <p className="text-sm text-slate-600 mt-1 truncate">
          Study file: <span className="font-mono text-slate-800">{activeFileName}</span>
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-[#06101E] overflow-hidden">
          <div className="h-[340px] flex items-center justify-center p-4 relative">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Chest X-ray undergoing validation pipeline"
                className="max-h-full max-w-full object-contain rounded opacity-90"
              />
            ) : (
              <p className="text-xs text-slate-400">Radiograph staged for verification</p>
            )}
            {running ? (
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1 bg-cyan-400/90 animate-pulse"
              />
            ) : null}
          </div>
          <div className="px-4 py-3 border-t border-white/10 text-xs text-slate-300 font-mono">
            Target tensor: 224×224 RGB · ImageNet normalization
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Pipeline Execution Stages
          </h2>

          <ol className="space-y-4">
            {steps.map((step, index) => (
              <li key={step.label} className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {step.state === 'done' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
                  ) : step.state === 'warning' ? (
                    <ShieldAlert className="w-5 h-5 text-amber-600" aria-hidden="true" />
                  ) : step.state === 'active' ? (
                    <Loader2 className="w-5 h-5 text-cyan-600 animate-spin" aria-hidden="true" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-300" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">
                    {index + 1}. {step.label}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>

          {error ? (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
              >
                {error}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="px-4 py-2 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-xs font-medium transition-colors"
              >
                Return to Upload
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
