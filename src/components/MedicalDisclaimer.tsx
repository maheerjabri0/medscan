import { ShieldAlert } from 'lucide-react';

interface MedicalDisclaimerProps {
  compact?: boolean;
}

export function MedicalDisclaimer({ compact = false }: MedicalDisclaimerProps) {
  if (compact) {
    return (
      <p className="text-xs text-slate-500 leading-relaxed flex items-start gap-2">
        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Educational and research prototype only — not clinically validated for diagnostic use.
          All chest radiographs require review by a qualified radiologist.
        </span>
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-4 py-3 flex items-start gap-3">
      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="text-xs text-amber-950/90 leading-relaxed">
        <span className="font-semibold text-amber-950">Medical Research Disclaimer: </span>
        MedScan AI is an educational and research prototype, not a clinically validated diagnostic
        device. Never treat automated outputs or attention heatmaps as confirmed diagnoses. Always
        communicate uncertainty and refer images to a board-certified radiologist.
      </div>
    </div>
  );
}
