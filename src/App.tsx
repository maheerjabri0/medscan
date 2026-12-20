import { useCallback, useEffect, useState } from 'react';
import { Menu, Upload } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ApiError, medscanApi } from './lib/api';
import { AboutModelPage } from './pages/AboutModelPage';
import { AnalysisPage, type PipelineStep } from './pages/AnalysisPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { ResultsPage } from './pages/ResultsPage';
import { SettingsPage } from './pages/SettingsPage';
import { UploadPage } from './pages/UploadPage';
import type { DashboardStats, ModelStatus, PageId, ScanRecord, User } from './types/medscan';

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Dashboard',
  upload: 'Upload X-Ray',
  analysis: 'AI Analysis',
  results: 'Analysis Results',
  history: 'Scan History',
  model: 'About Model',
  settings: 'Settings',
  auth: 'Account Access',
};

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Session token strictly held in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [selectedScan, setSelectedScan] = useState<ScanRecord | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Pipeline state for AI Analysis view
  const [analysisRunning, setAnalysisRunning] = useState(false);
  const [analysisFileName, setAnalysisFileName] = useState<string | null>(null);
  const [analysisPreviewUrl, setAnalysisPreviewUrl] = useState<string | null>(null);
  const [analysisSteps, setAnalysisSteps] = useState<PipelineStep[]>([]);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const refreshModelStatus = useCallback(async () => {
    try {
      const status = await medscanApi.modelStatus();
      setModelStatus(status);
    } catch {
      setModelStatus(null);
    }
  }, []);

  const refreshWorkspaceData = useCallback(async (activeToken: string | null) => {
    if (!activeToken) {
      setStats(null);
      setScans([]);
      return;
    }
    setLoadingData(true);
    try {
      const [statsRes, historyRes] = await Promise.all([
        medscanApi.stats(activeToken),
        medscanApi.history(activeToken),
      ]);
      setStats(statsRes);
      setScans(historyRes.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken(null);
        setUser(null);
        setStats(null);
        setScans([]);
        setAuthNotice('Your session expired. Please sign in again.');
        setActivePage('auth');
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    refreshModelStatus();
  }, [refreshModelStatus]);

  useEffect(() => {
    refreshWorkspaceData(token);
  }, [token, refreshWorkspaceData]);

  useEffect(() => {
    return () => {
      if (analysisPreviewUrl) URL.revokeObjectURL(analysisPreviewUrl);
    };
  }, [analysisPreviewUrl]);

  const handleAuthenticated = (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    setAuthNotice(null);
    setActivePage('dashboard');
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setStats(null);
    setScans([]);
    setSelectedScan(null);
    setActivePage('dashboard');
  };

  const handleSelectScan = (scan: ScanRecord) => {
    setSelectedScan(scan);
    setActivePage('results');
  };

  const handleDeleteScan = async (scanId: string) => {
    if (!token) return;
    await medscanApi.deleteScan(token, scanId);
    if (selectedScan?.id === scanId) {
      setSelectedScan(null);
      setActivePage('history');
    }
    await refreshWorkspaceData(token);
  };

  const handleReanalyzeScan = async (scanId: string) => {
    if (!token) return;
    const response = await medscanApi.reanalyzeScan(token, scanId);
    setSelectedScan(response.scan);
    setModelStatus(response.model_status);
    await refreshWorkspaceData(token);
  };

  const handleStartAnalysis = async (file: File, studyNote: string, previewUrl: string) => {
    if (!token) {
      setAuthNotice('Please sign in to submit chest X-ray uploads.');
      setActivePage('auth');
      return;
    }

    if (analysisPreviewUrl) {
      URL.revokeObjectURL(analysisPreviewUrl);
    }
    // Clone preview blob URL for the analysis screen
    const analysisUrl = URL.createObjectURL(file);
    setAnalysisPreviewUrl(analysisUrl);
    setAnalysisFileName(file.name);
    setAnalysisError(null);
    setAnalysisRunning(true);

    setAnalysisSteps([
      {
        label: 'File format & size validation',
        detail: 'Checking MIME type, magic bytes, and upload size limit on the server.',
        state: 'active',
      },
      {
        label: 'Resolution & channel inspection',
        detail: 'Parsing PNG/JPEG header dimensions and calculating SHA-256 checksum.',
        state: 'pending',
      },
      {
        label: 'Preprocessing configuration',
        detail: 'Preparing 224×224 RGB tensor specification with ImageNet normalization.',
        state: 'pending',
      },
      {
        label: 'Model execution',
        detail: 'Running AI visual screening via the configured server-side analysis engine.',
        state: 'pending',
      },
      {
        label: 'Grad-CAM explainability check',
        detail: 'Checking availability of layer-gradient attention heatmaps.',
        state: 'pending',
      },
    ]);

    setActivePage('analysis');
    // Revoke caller's preview if unused
    void previewUrl;

    try {
      const response = await medscanApi.analyze(token, file, studyNote);

      setModelStatus(response.model_status);
      setSelectedScan(response.scan);

      const isConfigured = response.scan.analysis_status !== 'MODEL_NOT_CONFIGURED';

      setAnalysisSteps([
        {
          label: 'File format & size validation',
          detail: `Verified ${response.scan.mime_type} with valid magic bytes.`,
          state: 'done',
        },
        {
          label: 'Resolution & channel inspection',
          detail: `${response.validation.width}×${response.validation.height} px · ${response.validation.channels} channels · SHA-256 recorded.`,
          state: 'done',
        },
        {
          label: 'Preprocessing configuration',
          detail: response.validation.preprocessing_target,
          state: 'done',
        },
        {
          label: 'Radiographic screening',
          detail: isConfigured
            ? `Screening complete — ${response.scan.predicted_class ?? 'reviewed'}.`
            : 'Screening is currently unavailable; radiograph saved for manual review.',
          state: isConfigured ? 'done' : 'warning',
        },
        {
          label: 'Anatomical observations',
          detail: response.scan.findings?.is_chest_xray
            ? 'Structured findings prepared for lung fields, cardiac silhouette, costophrenic angles, mediastinum, and pleura.'
            : 'Refer to the screening summary for details.',
          state: response.scan.findings?.is_chest_xray ? 'done' : 'warning',
        },
      ]);

      await refreshWorkspaceData(token);
      setAnalysisRunning(false);
      setTimeout(() => {
        setActivePage('results');
      }, 650);
    } catch (err) {
      setAnalysisRunning(false);
      const msg = err instanceof ApiError ? err.message : 'Upload validation failed.';
      setAnalysisError(msg);
      setAnalysisSteps((prev) =>
        prev.map((step, i) => (i === 0 ? { ...step, state: 'warning', detail: msg } : step))
      );
    }
  };

  const maxUploadMb = modelStatus?.max_upload_mb ?? 10;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      <Sidebar
        activePage={activePage}
        onNavigate={(page) => {
          setAuthNotice(null);
          setActivePage(page);
        }}
        user={user}
        onLogout={handleLogout}
        hasActiveScan={Boolean(selectedScan || analysisFileName)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single-row top header matching SaaS workspace contract */}
        <header className="h-16 sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">MedScan AI</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {PAGE_TITLES[activePage]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activePage !== 'upload' && activePage !== 'auth' ? (
              <button
                type="button"
                onClick={() => setActivePage(user ? 'upload' : 'auth')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B192C] hover:bg-[#132842] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                {user ? 'Upload X-Ray' : 'Sign In'}
              </button>
            ) : null}
          </div>
        </header>

        {/* Main page content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1360px] w-full mx-auto">
          {activePage === 'dashboard' ? (
            <DashboardPage
              user={user}
              stats={stats}
              recentScans={scans}
              modelStatus={modelStatus}
              loading={loadingData}
              onNavigate={setActivePage}
              onSelectScan={handleSelectScan}
            />
          ) : null}

          {activePage === 'upload' ? (
            <UploadPage
              user={user}
              maxUploadMb={maxUploadMb}
              onNavigate={setActivePage}
              onStartAnalysis={handleStartAnalysis}
            />
          ) : null}

          {activePage === 'analysis' ? (
            <AnalysisPage
              activeFileName={analysisFileName}
              previewUrl={analysisPreviewUrl}
              steps={analysisSteps}
              error={analysisError}
              running={analysisRunning}
              onNavigate={setActivePage}
            />
          ) : null}

          {activePage === 'results' ? (
            <ResultsPage
              scan={selectedScan}
              token={token}
              modelStatus={modelStatus}
              onNavigate={setActivePage}
              onDeleteScan={handleDeleteScan}
              onReanalyzeScan={handleReanalyzeScan}
            />
          ) : null}

          {activePage === 'history' ? (
            <HistoryPage
              user={user}
              scans={scans}
              loading={loadingData}
              onNavigate={setActivePage}
              onSelectScan={handleSelectScan}
              onDeleteScan={handleDeleteScan}
            />
          ) : null}

          {activePage === 'model' ? <AboutModelPage modelStatus={modelStatus} /> : null}

          {activePage === 'settings' ? (
            <SettingsPage
              user={user}
              token={token}
              onNavigate={setActivePage}
              onModelStatusRefresh={refreshModelStatus}
            />
          ) : null}

          {activePage === 'auth' ? (
            <AuthPage
              onAuthenticated={handleAuthenticated}
              onCancel={() => setActivePage('dashboard')}
              notice={authNotice}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
