import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, CheckCircle2, FileImage, Lock, Upload, X } from 'lucide-react';
import { MedicalDisclaimer } from '../components/MedicalDisclaimer';
import { formatBytes } from '../lib/api';
import type { PageId, User } from '../types/medscan';

interface UploadPageProps {
  user: User | null;
  maxUploadMb: number;
  onNavigate: (page: PageId) => void;
  onStartAnalysis: (file: File, studyNote: string, previewUrl: string) => void;
}

interface PreviewMetadata {
  width: number;
  height: number;
  aspectRatio: string;
}

const ACCEPTED_TYPES = ['image/png', 'image/jpeg'];
const ACCEPTED_EXT = /\.(png|jpe?g)$/i;

export function UploadPage({
  user,
  maxUploadMb,
  onNavigate,
  onStartAnalysis,
}: UploadPageProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<PreviewMetadata | null>(null);
  const [studyNote, setStudyNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const validateAndLoad = (file: File) => {
    setError(null);

    if (!ACCEPTED_TYPES.includes(file.type) && !ACCEPTED_EXT.test(file.name)) {
      setError('Unsupported file format. Please upload a PNG, JPG, or JPEG chest X-ray image.');
      return;
    }

    const maxBytes = maxUploadMb * 1024 * 1024;
    if (file.size === 0 || file.size > maxBytes) {
      setError(`File size must be greater than 0 bytes and under ${maxUploadMb} MB.`);
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth < 128 || img.naturalHeight < 128) {
        URL.revokeObjectURL(url);
        setError(
          `Image dimensions (${img.naturalWidth}×${img.naturalHeight}) are too small. Minimum resolution is 128×128 pixels.`
        );
        setSelectedFile(null);
        setPreviewUrl(null);
        setMetadata(null);
        return;
      }
      setSelectedFile(file);
      setPreviewUrl(url);
      setMetadata({
        width: img.naturalWidth,
        height: img.naturalHeight,
        aspectRatio: (img.naturalWidth / img.naturalHeight).toFixed(2),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('The selected file could not be decoded as a valid image.');
    };
    img.src = url;
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) validateAndLoad(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndLoad(file);
  };

  const handleClear = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setMetadata(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  if (!user) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Upload Chest X-Ray
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Validate and stage a chest radiograph for deep learning analysis.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center max-w-2xl">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-slate-900 mt-4">
            Sign in required to upload images
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
            Uploaded chest radiographs are stored privately per researcher account in SQLite and
            never exposed publicly. Please sign in or create an account first.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="mt-5 px-5 py-2.5 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-sm font-medium transition-colors"
          >
            Login / Register
          </button>
        </div>

        <MedicalDisclaimer />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          Upload Chest X-Ray
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Submit a de-identified PA or AP chest radiograph (PNG, JPG, or JPEG · max {maxUploadMb}{' '}
          MB).
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Dropzone / Preview */}
        <div className="xl:col-span-7 space-y-4">
          {!selectedFile || !previewUrl ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              aria-label="Upload chest X-ray image dropzone"
              className={`rounded-xl border-2 border-dashed p-12 text-center cursor-pointer transition-colors ${
                dragging
                  ? 'border-cyan-500 bg-cyan-50/70'
                  : 'border-slate-300 bg-white hover:border-cyan-500/70 hover:bg-slate-50/60'
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-cyan-700 mx-auto flex items-center justify-center">
                <Upload className="w-6 h-6" aria-hidden="true" />
              </div>
              <p className="font-display text-base font-semibold text-slate-900 mt-4">
                Drag and drop chest X-ray image here
              </p>
              <p className="text-sm text-slate-500 mt-1">
                or click to browse from your computer
              </p>
              <p className="text-xs text-slate-400 mt-4 font-mono">
                PNG · JPG · JPEG · Min 128×128 px · Max {maxUploadMb} MB
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <FileImage className="w-4 h-4 text-cyan-700 shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-900 truncate">
                    {selectedFile.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  Remove
                </button>
              </div>
              <div className="bg-[#06101E] h-[380px] sm:h-[440px] flex items-center justify-center p-4">
                <img
                  src={previewUrl}
                  alt="Preview of uploaded chest X-ray"
                  className="max-h-full max-w-full object-contain rounded"
                />
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 font-mono tabular-nums">
                <span>Format: {selectedFile.type || 'image'}</span>
                <span aria-hidden="true">·</span>
                <span>Size: {formatBytes(selectedFile.size)}</span>
                {metadata ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Dimensions: {metadata.width}×{metadata.height} px
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Aspect: {metadata.aspectRatio}</span>
                  </>
                ) : null}
              </div>
            </div>
          )}

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        {/* Validation checklist + Study note + CTA */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Pre-Analysis Validation
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Both client-side checks and server magic-byte verification protect the pipeline.
            </p>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-700">
            <li className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${selectedFile ? 'text-emerald-600' : 'text-slate-300'}`}
                aria-hidden="true"
              />
              <span>Supported image MIME type (PNG, JPG, JPEG)</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${selectedFile ? 'text-emerald-600' : 'text-slate-300'}`}
                aria-hidden="true"
              />
              <span>File size within {maxUploadMb} MB security limit</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${metadata ? 'text-emerald-600' : 'text-slate-300'}`}
                aria-hidden="true"
              />
              <span>Minimum 128×128 pixel resolution verified</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-slate-300" aria-hidden="true" />
              <span>Server-side SHA-256 hash & header verification on submit</span>
            </li>
          </ul>

          <div className="pt-4 border-t border-slate-200">
            <label
              htmlFor="study-note"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Optional study reference note (de-identified only)
            </label>
            <textarea
              id="study-note"
              rows={3}
              maxLength={280}
              value={studyNote}
              onChange={(e) => setStudyNote(e.target.value)}
              placeholder="Example: PA projection research sample — do not enter patient names, DOB, or MRN."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600 resize-none"
            />
            <p className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
              <span>Never include personally identifiable patient information.</span>
              <span className="font-mono tabular-nums">{studyNote.length}/280</span>
            </p>
          </div>

          <button
            type="button"
            disabled={!selectedFile || !previewUrl}
            onClick={() => {
              if (selectedFile && previewUrl) {
                onStartAnalysis(selectedFile, studyNote, previewUrl);
              }
            }}
            className="w-full h-11 rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold transition-colors"
          >
            Analyze X-Ray
          </button>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Uploaded radiographs are validated for format and image quality before generating
            structured thoracic screening observations. Findings are educational only and do not
            replace a board-certified radiologist.
          </p>
        </div>
      </div>

      <MedicalDisclaimer />
    </div>
  );
}
