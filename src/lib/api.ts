import type {
  AnalyzeResponse,
  DashboardStats,
  HealthResponse,
  ModelStatus,
  ScanRecord,
  User,
  UserSettings,
} from '../types/medscan';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

function buildUrl(endpoint: string): string {
  return `${API_BASE}${endpoint}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(
  endpoint: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(buildUrl(endpoint), {
    ...options,
    headers,
  });

  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    const message =
      (data && (data.error || data.detail)) ||
      `Request failed with status ${response.status}.`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const medscanApi = {
  health(): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/api/health');
  },

  modelStatus(): Promise<ModelStatus> {
    return requestJson<ModelStatus>('/api/model-status');
  },

  register(payload: {
    email: string;
    password: string;
    full_name: string;
    institution: string;
  }): Promise<{ token: string; user: User }> {
    return requestJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }): Promise<{ token: string; user: User }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me(token: string): Promise<{ user: User }> {
    return requestJson('/api/auth/me', {}, token);
  },

  changePassword(
    token: string,
    payload: { current_password: string; new_password: string }
  ): Promise<{ status: string; message: string }> {
    return requestJson(
      '/api/auth/change-password',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    );
  },

  stats(token: string): Promise<DashboardStats> {
    return requestJson<DashboardStats>('/api/stats', {}, token);
  },

  history(token: string): Promise<{ items: ScanRecord[]; count: number }> {
    return requestJson('/api/history', {}, token);
  },

  getScan(token: string, id: string): Promise<{ scan: ScanRecord; model_status: ModelStatus }> {
    return requestJson(`/api/history/${encodeURIComponent(id)}`, {}, token);
  },

  deleteScan(token: string, id: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson(
      `/api/history/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    );
  },

  analyze(token: string, file: File, studyNote: string): Promise<AnalyzeResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (studyNote.trim()) {
      formData.append('study_note', studyNote.trim());
    }
    return requestJson<AnalyzeResponse>(
      '/api/analyze',
      { method: 'POST', body: formData },
      token
    );
  },

  reanalyzeScan(
    token: string,
    id: string
  ): Promise<{ scan: ScanRecord; model_status: ModelStatus }> {
    return requestJson(
      `/api/history/${encodeURIComponent(id)}/analyze`,
      { method: 'POST' },
      token
    );
  },

  getSettings(token: string): Promise<UserSettings> {
    return requestJson<UserSettings>('/api/settings', {}, token);
  },

  updateSettings(
    token: string,
    payload: Partial<Pick<UserSettings, 'allow_training_use' | 'default_heatmap_opacity' | 'fastapi_endpoint_url'>>
  ): Promise<UserSettings> {
    return requestJson<UserSettings>(
      '/api/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    );
  },

  async fetchProtectedBlobUrl(token: string, endpoint: string): Promise<string> {
    const response = await fetch(buildUrl(endpoint), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new ApiError('Unable to load protected radiograph.', response.status);
    }
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  },
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
