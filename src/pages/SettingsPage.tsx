import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiError, medscanApi } from '../lib/api';
import type { HealthResponse, ModelStatus, PageId, User } from '../types/medscan';

interface SettingsPageProps {
  user: User | null;
  token: string | null;
  onNavigate: (page: PageId) => void;
  onModelStatusRefresh: () => Promise<void>;
}

export function SettingsPage({
  user,
  token,
  onNavigate,
  onModelStatusRefresh,
}: SettingsPageProps) {
  const [allowTrainingUse, setAllowTrainingUse] = useState(false);
  const [heatmapOpacity, setHeatmapOpacity] = useState(0.45);
  const [fastapiUrl, setFastapiUrl] = useState('http://localhost:8000');
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwStatus, setPwStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthResponse | null>(null);
  const [modelResult, setModelResult] = useState<ModelStatus | null>(null);

  useEffect(() => {
    if (!token) return;
    setLoadingSettings(true);
    medscanApi
      .getSettings(token)
      .then((res) => {
        setAllowTrainingUse(res.allow_training_use);
        setHeatmapOpacity(res.default_heatmap_opacity);
        setFastapiUrl(res.fastapi_endpoint_url);
      })
      .catch(() => {})
      .finally(() => setLoadingSettings(false));
  }, [token]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      const updated = await medscanApi.updateSettings(token, {
        allow_training_use: allowTrainingUse,
        default_heatmap_opacity: heatmapOpacity,
        fastapi_endpoint_url: fastapiUrl,
      });
      setAllowTrainingUse(updated.allow_training_use);
      setHeatmapOpacity(updated.default_heatmap_opacity);
      setFastapiUrl(updated.fastapi_endpoint_url);
      setSaveMessage('Preferences saved to SQLite.');
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Unable to save preferences.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setPwSaving(true);
    setPwStatus(null);
    try {
      await medscanApi.changePassword(token, {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setPwStatus({ type: 'ok', text: 'Account password updated.' });
    } catch (err) {
      setPwStatus({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to update password.',
      });
    } finally {
      setPwSaving(false);
    }
  };

  const runHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      const [h, m] = await Promise.all([medscanApi.health(), medscanApi.modelStatus()]);
      setHealthResult(h);
      setModelResult(m);
      await onModelStatusRefresh();
    } finally {
      setCheckingHealth(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          Settings
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage privacy consent, visualization defaults, backend checks, and account security.
        </p>
      </div>

      {/* Live backend health check (available to everyone) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Backend & Model Diagnostics
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Queries <span className="font-mono">GET /api/health</span> and{' '}
              <span className="font-mono">GET /api/model-status</span> on the active server.
            </p>
          </div>
          <button
            type="button"
            disabled={checkingHealth}
            onClick={runHealthCheck}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-800 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            {checkingHealth ? 'Checking...' : 'Check Backend Status'}
          </button>
        </div>

        {healthResult && modelResult ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 text-xs">
            <div>
              <dt className="text-slate-500">API Service</dt>
              <dd className="font-medium text-emerald-700 mt-0.5">{healthResult.service}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Database</dt>
              <dd className="font-mono text-slate-900 mt-0.5">{healthResult.database}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Model Status</dt>
              <dd
                className={`font-mono font-medium mt-0.5 ${
                  modelResult.configured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {modelResult.status}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Runtime</dt>
              <dd className="font-mono text-slate-900 mt-0.5">{modelResult.runtime}</dd>
            </div>
          </dl>
        ) : null}
      </section>

      {!user ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center max-w-xl">
          <Lock className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-900 mt-3">
            Sign in to edit account privacy and security settings
          </p>
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="mt-4 px-4 py-2 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-xs font-medium transition-colors"
          >
            Login / Register
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Privacy & Visualization Preferences */}
          <form
            onSubmit={handleSaveSettings}
            className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5"
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-cyan-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Privacy & Visualization Preferences
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Persisted per user inside SQLite (<span className="font-mono">user_settings</span>).
                </p>
              </div>
            </div>

            {loadingSettings ? (
              <div className="h-24 rounded bg-slate-100 animate-pulse" />
            ) : (
              <>
                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowTrainingUse}
                    onChange={(e) => setAllowTrainingUse(e.target.checked)}
                    className="mt-0.5 accent-cyan-600 w-4 h-4 rounded"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong className="text-slate-900 block">
                      Explicit permission for de-identified research training
                    </strong>
                    Off by default. Uploaded medical images are never used for model training or
                    external sharing unless you explicitly opt in.
                  </span>
                </label>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="heatmap-opacity"
                      className="text-xs font-medium text-slate-700"
                    >
                      Default Grad-CAM overlay opacity
                    </label>
                    <span className="font-mono text-xs tabular-nums text-slate-600">
                      {Math.round(heatmapOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    id="heatmap-opacity"
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.05}
                    value={heatmapOpacity}
                    onChange={(e) => setHeatmapOpacity(Number(e.target.value))}
                    className="w-full accent-cyan-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fastapi-url"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Local FastAPI backend reference URL
                  </label>
                  <input
                    id="fastapi-url"
                    type="url"
                    value={fastapiUrl}
                    onChange={(e) => setFastapiUrl(e.target.value)}
                    placeholder="http://localhost:8000"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Stored as a reference note for local deployments. To point the frontend directly
                    at FastAPI, set <span className="font-mono">VITE_API_BASE_URL</span> in your{' '}
                    <span className="font-mono">.env</span> file.
                  </p>
                </div>

                {saveError ? (
                  <p className="text-xs text-red-700">{saveError}</p>
                ) : null}
                {saveMessage ? (
                  <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {saveMessage}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-5 py-2.5 rounded-lg bg-[#0B192C] hover:bg-[#132842] disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
                >
                  {savingSettings ? 'Saving...' : 'Save Preferences'}
                </button>
              </>
            )}
          </form>

          {/* Security / Password */}
          <form
            onSubmit={handlePasswordChange}
            className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Account Security
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Signed in as <span className="font-medium text-slate-700">{user.email}</span>
              </p>
            </div>

            <div>
              <label
                htmlFor="current-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                New password (min 8 characters)
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>

            {pwStatus ? (
              <p className={`text-xs ${pwStatus.type === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>
                {pwStatus.text}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={pwSaving}
              className="w-full h-10 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-900 text-xs font-semibold transition-colors"
            >
              {pwSaving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
