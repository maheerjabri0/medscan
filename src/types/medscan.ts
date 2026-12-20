export type PageId =
  | 'dashboard'
  | 'upload'
  | 'analysis'
  | 'results'
  | 'history'
  | 'model'
  | 'settings'
  | 'auth';

export interface User {
  id: string;
  email: string;
  full_name: string;
  institution: string;
  role: string;
  created_at: string;
}

export interface AnalysisFindings {
  is_chest_xray: boolean;
  rejection_reason: string;
  image_quality: string;
  projection_estimate: string;
  uncertainty_level: string;
  summary: string;
  observations: {
    lung_fields: string;
    cardiac_silhouette: string;
    costophrenic_angles: string;
    mediastinum: string;
    pleural_space: string;
  };
  uncertainty_notes: string;
  recommended_action: string;
  score_label: string;
  source_engine: string;
}

export interface ScanRecord {
  id: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  width: number;
  height: number;
  color_channels: number;
  sha256_hash: string;
  study_note: string;
  analysis_status: 'MODEL_NOT_CONFIGURED' | 'COMPLETED' | 'UNCERTAIN' | 'INVALID_IMAGE';
  predicted_class: string | null;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  findings?: AnalysisFindings | null;
  abnormality_category: 'Pending Model' | 'Normal' | 'Abnormal';
  model_architecture: string | null;
  gradcam_available: boolean;
  image_url: string;
  heatmap_url?: string | null;
  overlay_url?: string | null;
  created_at: string;
  disclaimer: string;
}

export interface ModelStatus {
  configured: boolean;
  status: string;
  runtime: string;
  python_backend_available?: boolean;
  checkpoint_found: string | null;
  expected_checkpoint_path: string;
  architecture: string;
  input_size: [number, number];
  supported_classes: string[];
  gradcam_supported: boolean;
  gradcam_active: boolean;
  max_upload_mb?: number;
  val_macro_auc?: number | null;
  message: string;
  setup_commands: string[];
}

export interface ValidationInfo {
  format_verified: boolean;
  magic_bytes_ok: boolean;
  width: number;
  height: number;
  channels: number;
  sha256: string;
  preprocessing_target: string;
}

export interface AnalyzeResponse {
  scan: ScanRecord;
  model_status: ModelStatus;
  validation: ValidationInfo;
}

export interface DashboardStats {
  total_scans: number;
  normal_count: number;
  abnormal_count: number;
  pending_model_count: number;
  class_distribution: Array<{
    condition: string;
    shortLabel: string;
    count: number;
  }>;
  upload_activity: Array<{
    date: string;
    label: string;
    uploads: number;
  }>;
  model_configured: boolean;
}

export interface UserSettings {
  allow_training_use: boolean;
  default_heatmap_opacity: number;
  fastapi_endpoint_url: string;
  updated_at: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  database: string;
  total_records: number;
  model_status: string;
  timestamp: string;
}

export const SUPPORTED_CONDITIONS = [
  {
    name: 'Normal Chest X-ray',
    code: 'Normal',
    summary: 'No acute cardiopulmonary abnormality identified by a trained classifier.',
  },
  {
    name: 'Pneumonia',
    code: 'Pneumonia',
    summary: 'Airspace opacity or consolidation patterns potentially consistent with pulmonary infection.',
  },
  {
    name: 'Tuberculosis (TB)',
    code: 'TB',
    summary: 'Apical infiltrates, cavitary findings, or nodular opacities associated with screening cohorts.',
  },
  {
    name: 'Cardiomegaly',
    code: 'Cardiomegaly',
    summary: 'Enlarged cardiothoracic ratio relative to thoracic cavity width on PA/AP projection.',
  },
  {
    name: 'Pleural Effusion',
    code: 'Pleural Effusion',
    summary: 'Blunting of costophrenic angles or dependent fluid layering within the pleural space.',
  },
] as const;
