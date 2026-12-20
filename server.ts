import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = 'gemini-helium';
const geminiClient = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(ROOT_DIR, process.env.MEDSCAN_DB_PATH || 'data/medscan.db');
const MAX_UPLOAD_MB = Math.min(Math.max(Number(process.env.MEDSCAN_MAX_UPLOAD_MB || 10), 1), 25);
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

// Ephemeral fallback avoids hardcoded credentials when SESSION_SECRET is unset in dev.
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SUPPORTED_CLASSES = [
  'Normal Chest X-ray',
  'Pneumonia',
  'Tuberculosis (TB)',
  'Cardiomegaly',
  'Pleural Effusion',
] as const;

const MODEL_WEIGHT_CANDIDATES = [
  process.env.MEDSCAN_MODEL_PATH || 'ml/weights/medscan_densenet121.pt',
  'ml/weights/medscan_efficientnet_b0.pt',
  'ml/weights/medscan_efficientnet_b2.pt',
];

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// Initialize SQLite database
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    institution TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'researcher',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY,
    allow_training_use INTEGER NOT NULL DEFAULT 0,
    default_heatmap_opacity REAL NOT NULL DEFAULT 0.45,
    fastapi_endpoint_url TEXT NOT NULL DEFAULT 'http://localhost:8000',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    color_channels INTEGER NOT NULL,
    sha256_hash TEXT NOT NULL,
    study_note TEXT NOT NULL DEFAULT '',
    analysis_status TEXT NOT NULL,
    predicted_class TEXT,
    confidence REAL,
    probabilities_json TEXT,
    abnormality_category TEXT NOT NULL,
    model_architecture TEXT,
    gradcam_available INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_scans_user_created ON scans(user_id, created_at DESC);
`);

// Safe schema migration for existing SQLite databases
const scanCols = db.prepare('PRAGMA table_info(scans)').all() as Array<{ name: string }>;
if (!scanCols.some((c) => c.name === 'findings_json')) {
  db.exec('ALTER TABLE scans ADD COLUMN findings_json TEXT;');
}

interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  institution: string;
  role: string;
  created_at: string;
}

interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function createSessionToken(userId: string): string {
  const payload = {
    sub: userId,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifySessionToken(token: string): { sub: string } | null {
  const segments = token.split('.');
  if (segments.length !== 2) return null;
  const [encoded, providedSig] = segments;
  if (!encoded || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

function getAuthenticatedUser(req: Request): AuthenticatedUser | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const row = db
    .prepare(
      'SELECT id, email, full_name, institution, role, created_at FROM users WHERE id = ?'
    )
    .get(payload.sub) as AuthenticatedUser | undefined;
  return row ?? null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({
      error: 'Authentication required',
      detail: 'Please sign in or register an account to access protected medical records.',
    });
    return;
  }
  req.user = user;
  next();
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name || 'xray_upload.png');
  return base.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'xray_upload.png';
}

function sanitizeNote(note: string): string {
  return note.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 280);
}

function inspectImageBuffer(buf: Buffer): {
  valid: boolean;
  mimeType: 'image/png' | 'image/jpeg' | null;
  extension: '.png' | '.jpg' | null;
  width: number;
  height: number;
  channels: number;
  error?: string;
} {
  if (buf.length < 24) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      width: 0,
      height: 0,
      channels: 0,
      error: 'Uploaded file is too small to be a valid chest X-ray image.',
    };
  }

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const chunkType = buf.toString('ascii', 12, 16);
    if (chunkType !== 'IHDR') {
      return {
        valid: false,
        mimeType: null,
        extension: null,
        width: 0,
        height: 0,
        channels: 0,
        error: 'Malformed PNG header detected.',
      };
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf[25];
    const channels = colorType === 0 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 3;
    return validateDimensions('image/png', '.png', width, height, channels);
  }

  // JPEG magic bytes: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) {
        break;
      }
      if (offset + 2 > buf.length) break;
      const segmentLength = buf.readUInt16BE(offset);
      if (segmentLength < 2 || offset + segmentLength > buf.length) break;

      // Start of Frame markers (baseline, progressive, etc.)
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 8 > buf.length) break;
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        const channels = buf[offset + 7] || 1;
        return validateDimensions('image/jpeg', '.jpg', width, height, channels);
      }
      offset += segmentLength;
    }
    return {
      valid: false,
      mimeType: null,
      extension: null,
      width: 0,
      height: 0,
      channels: 0,
      error: 'Unable to parse JPEG dimensions. File may be corrupted.',
    };
  }

  return {
    valid: false,
    mimeType: null,
    extension: null,
    width: 0,
    height: 0,
    channels: 0,
    error: 'Unsupported file format. Only validated PNG, JPG, and JPEG images are accepted.',
  };
}

function validateDimensions(
  mimeType: 'image/png' | 'image/jpeg',
  extension: '.png' | '.jpg',
  width: number,
  height: number,
  channels: number
) {
  if (width < 128 || height < 128) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      width,
      height,
      channels,
      error: `Image resolution (${width}x${height}) is below the minimum 128x128 requirement for chest radiograph analysis.`,
    };
  }
  if (width > 8192 || height > 8192) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      width,
      height,
      channels,
      error: `Image resolution (${width}x${height}) exceeds the maximum 8192x8192 pixel limit.`,
    };
  }
  return { valid: true, mimeType, extension, width, height, channels };
}

interface ParsedMultipart {
  file?: {
    filename: string;
    contentType: string;
    data: Buffer;
  };
  fields: Record<string, string>;
}

function parseMultipartFormData(rawBody: Buffer, contentTypeHeader: string): ParsedMultipart {
  const boundaryMatch = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    throw new Error('Missing multipart boundary header.');
  }
  const boundary = `--${(boundaryMatch[1] || boundaryMatch[2]).trim()}`;
  const boundaryBuf = Buffer.from(boundary, 'utf8');
  const headerSeparator = Buffer.from('\r\n\r\n', 'utf8');
  const result: ParsedMultipart = { fields: {} };

  let cursor = rawBody.indexOf(boundaryBuf);
  while (cursor !== -1) {
    cursor += boundaryBuf.length;
    if (rawBody.subarray(cursor, cursor + 2).toString('utf8') === '--') break;
    if (rawBody.subarray(cursor, cursor + 2).toString('utf8') === '\r\n') cursor += 2;

    const nextBoundary = rawBody.indexOf(boundaryBuf, cursor);
    if (nextBoundary === -1) break;

    const part = rawBody.subarray(cursor, nextBoundary - 2);
    const sepIndex = part.indexOf(headerSeparator);
    if (sepIndex !== -1) {
      const headerText = part.subarray(0, sepIndex).toString('utf8');
      const data = part.subarray(sepIndex + 4);
      const dispMatch = headerText.match(/content-disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i);
      if (dispMatch) {
        const fieldName = dispMatch[1];
        const filename = dispMatch[2];
        if (filename !== undefined) {
          const ctMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);
          result.file = {
            filename: sanitizeFilename(filename),
            contentType: ctMatch ? ctMatch[1].trim().toLowerCase() : 'application/octet-stream',
            data: Buffer.from(data),
          };
        } else {
          result.fields[fieldName] = data.toString('utf8');
        }
      }
    }
    cursor = nextBoundary;
  }

  return result;
}

interface AnalysisFindings {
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

interface VisionAnalysisOutput {
  analysis_status: 'COMPLETED' | 'UNCERTAIN' | 'INVALID_IMAGE' | 'MODEL_NOT_CONFIGURED';
  predicted_class: string | null;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  abnormality_category: 'Pending Model' | 'Normal' | 'Abnormal';
  model_architecture: string | null;
  findings: AnalysisFindings | null;
}

async function runGeminiXRayAnalysis(
  imageBuffer: Buffer,
  mimeType: string,
  studyNote: string
): Promise<VisionAnalysisOutput> {
  if (!geminiClient) {
    return {
      analysis_status: 'MODEL_NOT_CONFIGURED',
      predicted_class: null,
      confidence: null,
      probabilities: null,
      abnormality_category: 'Pending Model',
      model_architecture: null,
      findings: null,
    };
  }

  const base64Image = imageBuffer.toString('base64');
  const userPrompt = [
    'Perform an educational research screening review of this uploaded image.',
    'First verify whether this image is actually a chest radiograph (PA, AP, or lateral chest X-ray). If it is NOT a chest X-ray, set is_chest_xray to false and explain briefly in rejection_reason.',
    'If it IS a chest X-ray, evaluate relative visual likelihood across these exact 5 classes:',
    'Normal Chest X-ray, Pneumonia, Tuberculosis (TB), Cardiomegaly, Pleural Effusion.',
    'Return structured JSON only. Never claim a confirmed clinical diagnosis. Express uncertainty honestly when image quality is limited or visual features overlap.',
    studyNote ? `De-identified researcher note: ${studyNote}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await geminiClient.interactions.create({
    model: GEMINI_MODEL,
    system_instruction:
      'You are an educational medical imaging research assistant analyzing chest X-ray images. ' +
      'Provide careful, objective visual observations across lung fields, cardiac silhouette, costophrenic angles, mediastinum, and pleural spaces. ' +
      'Always emphasize uncertainty, avoid definitive diagnostic language, and recommend review by a qualified radiologist.',
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: base64Image,
      },
      {
        type: 'text',
        text: userPrompt,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          is_chest_xray: { type: 'boolean' },
          rejection_reason: { type: 'string' },
          predicted_class: {
            type: 'string',
            enum: [
              'Normal Chest X-ray',
              'Pneumonia',
              'Tuberculosis (TB)',
              'Cardiomegaly',
              'Pleural Effusion',
              'Not a Chest X-ray',
            ],
          },
          uncertainty_level: { type: 'string', enum: ['Low', 'Moderate', 'High'] },
          image_quality: { type: 'string', enum: ['Good', 'Adequate', 'Limited'] },
          projection_estimate: { type: 'string', enum: ['PA', 'AP', 'Lateral', 'Unclear'] },
          score_normal: { type: 'number' },
          score_pneumonia: { type: 'number' },
          score_tb: { type: 'number' },
          score_cardiomegaly: { type: 'number' },
          score_pleural_effusion: { type: 'number' },
          summary: { type: 'string' },
          lung_fields: { type: 'string' },
          cardiac_silhouette: { type: 'string' },
          costophrenic_angles: { type: 'string' },
          mediastinum: { type: 'string' },
          pleural_space: { type: 'string' },
          uncertainty_notes: { type: 'string' },
          recommended_action: { type: 'string' },
        },
        required: [
          'is_chest_xray',
          'rejection_reason',
          'predicted_class',
          'uncertainty_level',
          'image_quality',
          'projection_estimate',
          'score_normal',
          'score_pneumonia',
          'score_tb',
          'score_cardiomegaly',
          'score_pleural_effusion',
          'summary',
          'lung_fields',
          'cardiac_silhouette',
          'costophrenic_angles',
          'mediastinum',
          'pleural_space',
          'uncertainty_notes',
          'recommended_action',
        ],
      },
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('The AI vision service returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as {
    is_chest_xray: boolean;
    rejection_reason: string;
    predicted_class: string;
    uncertainty_level: string;
    image_quality: string;
    projection_estimate: string;
    score_normal: number;
    score_pneumonia: number;
    score_tb: number;
    score_cardiomegaly: number;
    score_pleural_effusion: number;
    summary: string;
    lung_fields: string;
    cardiac_silhouette: string;
    costophrenic_angles: string;
    mediastinum: string;
    pleural_space: string;
    uncertainty_notes: string;
    recommended_action: string;
  };

  if (!parsed.is_chest_xray || parsed.predicted_class === 'Not a Chest X-ray') {
    return {
      analysis_status: 'INVALID_IMAGE',
      predicted_class: 'Not a Chest X-ray',
      confidence: null,
      probabilities: null,
      abnormality_category: 'Pending Model',
      model_architecture: 'Chest Radiograph Screening',
      findings: {
        is_chest_xray: false,
        rejection_reason:
          parsed.rejection_reason ||
          'The uploaded image does not appear to be a chest radiograph.',
        image_quality: parsed.image_quality || 'Limited',
        projection_estimate: parsed.projection_estimate || 'Unclear',
        uncertainty_level: 'High',
        summary:
          parsed.rejection_reason ||
          'Screening skipped because the image could not be verified as a chest X-ray.',
        observations: {
          lung_fields: 'Not evaluated (non-radiograph image).',
          cardiac_silhouette: 'Not evaluated.',
          costophrenic_angles: 'Not evaluated.',
          mediastinum: 'Not evaluated.',
          pleural_space: 'Not evaluated.',
        },
        uncertainty_notes: 'Please upload a valid PA, AP, or lateral chest radiograph.',
        recommended_action: 'Upload a verified chest X-ray image (PNG, JPG, or JPEG).',
        score_label: 'Image rejected by radiograph verification check',
        source_engine: 'MedScan Screening Summary',
      },
    };
  }

  const rawScores = {
    'Normal Chest X-ray': Math.max(0, Number(parsed.score_normal) || 0),
    Pneumonia: Math.max(0, Number(parsed.score_pneumonia) || 0),
    'Tuberculosis (TB)': Math.max(0, Number(parsed.score_tb) || 0),
    Cardiomegaly: Math.max(0, Number(parsed.score_cardiomegaly) || 0),
    'Pleural Effusion': Math.max(0, Number(parsed.score_pleural_effusion) || 0),
  };

  const sum = Object.values(rawScores).reduce((acc, v) => acc + v, 0);
  const probabilities: Record<string, number> = {};
  if (sum > 0) {
    for (const cls of SUPPORTED_CLASSES) {
      probabilities[cls] = Number((rawScores[cls] / sum).toFixed(4));
    }
  } else {
    for (const cls of SUPPORTED_CLASSES) {
      probabilities[cls] = cls === parsed.predicted_class ? 1 : 0;
    }
  }

  let topClass = parsed.predicted_class;
  if (!SUPPORTED_CLASSES.includes(topClass as (typeof SUPPORTED_CLASSES)[number])) {
    topClass = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0][0];
  }
  const topScore = probabilities[topClass] ?? 0;
  const isUncertain =
    parsed.uncertainty_level === 'High' || parsed.image_quality === 'Limited' || topScore < 0.45;

  return {
    analysis_status: isUncertain ? 'UNCERTAIN' : 'COMPLETED',
    predicted_class: topClass,
    confidence: topScore,
    probabilities,
    abnormality_category: topClass === 'Normal Chest X-ray' ? 'Normal' : 'Abnormal',
    model_architecture: 'Chest Radiograph Screening',
    findings: {
      is_chest_xray: true,
      rejection_reason: '',
      image_quality: parsed.image_quality || 'Adequate',
      projection_estimate: parsed.projection_estimate || 'Unclear',
      uncertainty_level: parsed.uncertainty_level || 'Moderate',
      summary: parsed.summary,
      observations: {
        lung_fields: parsed.lung_fields,
        cardiac_silhouette: parsed.cardiac_silhouette,
        costophrenic_angles: parsed.costophrenic_angles,
        mediastinum: parsed.mediastinum,
        pleural_space: parsed.pleural_space,
      },
      uncertainty_notes: parsed.uncertainty_notes,
      recommended_action:
        parsed.recommended_action ||
        'Consult a board-certified radiologist for clinical interpretation.',
      score_label: 'Estimated relative likelihood across supported thoracic conditions (non-diagnostic)',
      source_engine: 'MedScan Screening Summary',
    },
  };
}

function getModelStatusPayload() {
  let checkpointFound: string | null = null;
  for (const relPath of MODEL_WEIGHT_CANDIDATES) {
    const resolved = path.resolve(ROOT_DIR, relPath);
    if (resolved.startsWith(ROOT_DIR + path.sep) && fs.existsSync(resolved)) {
      checkpointFound = relPath;
      break;
    }
  }

  const visionActive = Boolean(geminiClient);

  return {
    configured: visionActive,
    status: visionActive ? 'READY' : 'MODEL_NOT_CONFIGURED',
    runtime: visionActive ? 'clinical-screening-service' : 'express-sqlite-bridge',
    python_backend_available: fs.existsSync(path.resolve(ROOT_DIR, 'backend/main.py')),
    checkpoint_found: checkpointFound,
    expected_checkpoint_path: process.env.MEDSCAN_MODEL_PATH || 'ml/weights/medscan_densenet121.pt',
    architecture: visionActive
      ? 'Chest Radiograph Screening'
      : process.env.MEDSCAN_MODEL_ARCH || 'densenet121',
    input_size: [224, 224],
    supported_classes: [...SUPPORTED_CLASSES],
    gradcam_supported: true,
    gradcam_active: false,
    max_upload_mb: MAX_UPLOAD_MB,
    message: visionActive
      ? 'Chest radiograph screening is ready for educational and research review. Findings are non-diagnostic estimates and require radiologist confirmation.'
      : checkpointFound
        ? 'A trained chest radiograph checkpoint was detected on disk. Start the local imaging service to run screening.'
        : 'No trained screening model is currently configured. Predictions are disabled to avoid fabricated outputs.',
    setup_commands: [
      'python3 -m venv .venv && source .venv/bin/activate',
      'pip install -r backend/requirements.txt -r ml/requirements.txt',
      'python3 ml/train.py --manifest datasets/manifest.csv --data-dir datasets --arch densenet121 --epochs 25',
      'uvicorn backend.main:app --host 0.0.0.0 --port 8000',
    ],
  };
}

interface ScanRow {
  id: string;
  user_id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size_bytes: number;
  width: number;
  height: number;
  color_channels: number;
  sha256_hash: string;
  study_note: string;
  analysis_status: string;
  predicted_class: string | null;
  confidence: number | null;
  probabilities_json: string | null;
  findings_json: string | null;
  abnormality_category: string;
  model_architecture: string | null;
  gradcam_available: number;
  created_at: string;
}

function serializeScan(row: ScanRow) {
  let probabilities: Record<string, number> | null = null;
  if (row.probabilities_json) {
    try {
      probabilities = JSON.parse(row.probabilities_json) as Record<string, number>;
    } catch {
      probabilities = null;
    }
  }
  let findings: AnalysisFindings | null = null;
  if (row.findings_json) {
    try {
      findings = JSON.parse(row.findings_json) as AnalysisFindings;
    } catch {
      findings = null;
    }
  }
  return {
    id: row.id,
    original_filename: row.original_filename,
    mime_type: row.mime_type,
    file_size_bytes: row.file_size_bytes,
    width: row.width,
    height: row.height,
    color_channels: row.color_channels,
    sha256_hash: row.sha256_hash,
    study_note: row.study_note,
    analysis_status: row.analysis_status,
    predicted_class: row.predicted_class,
    confidence: row.confidence,
    probabilities,
    findings,
    abnormality_category: row.abnormality_category,
    model_architecture: row.model_architecture,
    gradcam_available: Boolean(row.gradcam_available),
    image_url: `/api/uploads/${row.id}`,
    created_at: row.created_at,
    disclaimer:
      'Educational and research prototype only. Not a clinically validated diagnostic system. Predictions do not constitute a medical diagnosis; consult a board-certified radiologist.',
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic defensive HTTP headers compatible with iframe preview
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin.replace(/\/$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use('/api/auth', express.json({ limit: '64kb' }));
app.use('/api/settings', express.json({ limit: '64kb' }));

// Public health endpoint
app.get('/api/health', (_req, res) => {
  const row = db.prepare('SELECT COUNT(*) as total FROM scans').get() as { total: number };
  res.json({
    status: 'ok',
    service: 'MedScan AI Backend Bridge',
    database: 'sqlite',
    total_records: Number(row?.total ?? 0),
    model_status: geminiClient ? 'READY' : 'MODEL_NOT_CONFIGURED',
    timestamp: new Date().toISOString(),
  });
});

// Public model configuration status endpoint
app.get('/api/model-status', (_req, res) => {
  res.json(getModelStatusPayload());
});

// Authentication routes
app.post('/api/auth/register', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim().slice(0, 80) : '';
  const institution =
    typeof req.body?.institution === 'string' ? req.body.institution.trim().slice(0, 100) : '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (fullName.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const passwordHash = hashPassword(password);

  db.prepare(
    'INSERT INTO users (id, email, full_name, institution, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, email, fullName, institution, 'researcher', passwordHash, createdAt);

  db.prepare(
    'INSERT INTO user_settings (user_id, allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at) VALUES (?, 0, 0.45, ?, ?)'
  ).run(userId, 'http://localhost:8000', createdAt);

  const token = createSessionToken(userId);
  res.status(201).json({
    token,
    user: { id: userId, email, full_name: fullName, institution, role: 'researcher', created_at: createdAt },
  });
});

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const row = db
    .prepare(
      'SELECT id, email, full_name, institution, role, password_hash, created_at FROM users WHERE email = ?'
    )
    .get(email) as (AuthenticatedUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = createSessionToken(row.id);
  res.json({
    token,
    user: {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      institution: row.institution,
      role: row.role,
      created_at: row.created_at,
    },
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/change-password', express.json({ limit: '16kb' }), requireAuth, (req: AuthedRequest, res) => {
  const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    return;
  }

  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(newPassword),
    req.user!.id
  );
  res.json({ status: 'updated', message: 'Password updated successfully.' });
});

// User settings routes
app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  let row = db
    .prepare(
      'SELECT allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at FROM user_settings WHERE user_id = ?'
    )
    .get(req.user!.id) as
    | {
        allow_training_use: number;
        default_heatmap_opacity: number;
        fastapi_endpoint_url: string;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO user_settings (user_id, allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at) VALUES (?, 0, 0.45, ?, ?)'
    ).run(req.user!.id, 'http://localhost:8000', now);
    row = {
      allow_training_use: 0,
      default_heatmap_opacity: 0.45,
      fastapi_endpoint_url: 'http://localhost:8000',
      updated_at: now,
    };
  }

  res.json({
    allow_training_use: Boolean(row.allow_training_use),
    default_heatmap_opacity: row.default_heatmap_opacity,
    fastapi_endpoint_url: row.fastapi_endpoint_url,
    updated_at: row.updated_at,
  });
});

app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  const allowTrainingUse = req.body?.allow_training_use ? 1 : 0;
  const rawOpacity = Number(req.body?.default_heatmap_opacity);
  const opacity = Number.isFinite(rawOpacity) ? Math.min(Math.max(rawOpacity, 0.1), 0.9) : 0.45;
  const rawEndpoint =
    typeof req.body?.fastapi_endpoint_url === 'string' ? req.body.fastapi_endpoint_url.trim().slice(0, 200) : '';
  let safeEndpoint = 'http://localhost:8000';
  if (rawEndpoint) {
    try {
      const parsed = new URL(rawEndpoint);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeEndpoint = parsed.toString().replace(/\/$/, '');
      }
    } catch {
      res.status(400).json({ error: 'Invalid FastAPI endpoint URL format.' });
      return;
    }
  }
  const updatedAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO user_settings (user_id, allow_training_use, default_heatmap_opacity, fastapi_endpoint_url, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       allow_training_use = excluded.allow_training_use,
       default_heatmap_opacity = excluded.default_heatmap_opacity,
       fastapi_endpoint_url = excluded.fastapi_endpoint_url,
       updated_at = excluded.updated_at`
  ).run(req.user!.id, allowTrainingUse, opacity, safeEndpoint, updatedAt);

  res.json({
    allow_training_use: Boolean(allowTrainingUse),
    default_heatmap_opacity: opacity,
    fastapi_endpoint_url: safeEndpoint,
    updated_at: updatedAt,
  });
});

// Dashboard statistics scoped to signed-in user
app.get('/api/stats', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      'SELECT analysis_status, abnormality_category, predicted_class, created_at FROM scans WHERE user_id = ? ORDER BY created_at DESC'
    )
    .all(req.user!.id) as Array<{
    analysis_status: string;
    abnormality_category: string;
    predicted_class: string | null;
    created_at: string;
  }>;

  const totalScans = rows.length;
  const normalCount = rows.filter((r) => r.abnormality_category === 'Normal').length;
  const abnormalCount = rows.filter((r) => r.abnormality_category === 'Abnormal').length;
  const pendingModelCount = rows.filter((r) => r.analysis_status === 'MODEL_NOT_CONFIGURED').length;

  const classDistribution = SUPPORTED_CLASSES.map((label) => ({
    condition: label,
    shortLabel: label.replace(' Chest X-ray', '').replace('Tuberculosis (TB)', 'TB'),
    count: rows.filter((r) => r.predicted_class === label).length,
  }));

  // Group uploads by day for the past 7 days
  const dailyMap = new Map<string, number>();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dailyMap.set(d.toISOString().slice(0, 10), 0);
  }
  for (const row of rows) {
    const dayKey = row.created_at.slice(0, 10);
    if (dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + 1);
    }
  }
  const uploadActivity = Array.from(dailyMap.entries()).map(([date, uploads]) => ({
    date,
    label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
    uploads,
  }));

  res.json({
    total_scans: totalScans,
    normal_count: normalCount,
    abnormal_count: abnormalCount,
    pending_model_count: pendingModelCount,
    class_distribution: classDistribution,
    upload_activity: uploadActivity,
    model_configured: Boolean(geminiClient),
  });
});

// Analyze X-Ray endpoint (multipart/form-data matching FastAPI contract)
app.post(
  '/api/analyze',
  requireAuth,
  express.raw({ type: 'multipart/form-data', limit: MAX_UPLOAD_BYTES + 1024 * 1024 }),
  async (req: AuthedRequest, res) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      res.status(400).json({ error: 'Request must use multipart/form-data with an image file field named "file".' });
      return;
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'Empty upload payload received.' });
      return;
    }

    let parsed: ParsedMultipart;
    try {
      parsed = parseMultipartFormData(req.body, contentType);
    } catch {
      res.status(400).json({ error: 'Invalid multipart upload format.' });
      return;
    }

    if (!parsed.file || parsed.file.data.length === 0) {
      res.status(400).json({ error: 'No image file found in the "file" field.' });
      return;
    }

    if (parsed.file.data.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: `File exceeds the ${MAX_UPLOAD_MB} MB upload limit.` });
      return;
    }

    const inspection = inspectImageBuffer(parsed.file.data);
    if (!inspection.valid || !inspection.mimeType || !inspection.extension) {
      res.status(422).json({ error: inspection.error || 'Image validation failed.' });
      return;
    }

    const scanId = crypto.randomUUID();
    const storedFilename = `${scanId}${inspection.extension}`;
    const resolvedTarget = path.resolve(UPLOADS_DIR, storedFilename);
    if (!resolvedTarget.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid target storage path.' });
      return;
    }

    fs.writeFileSync(resolvedTarget, parsed.file.data, { mode: 0o600 });

    const sha256Hash = crypto.createHash('sha256').update(parsed.file.data).digest('hex');
    const studyNote = sanitizeNote(parsed.fields.study_note || '');
    const createdAt = new Date().toISOString();

    let analysis: VisionAnalysisOutput;
    try {
      analysis = await runGeminiXRayAnalysis(parsed.file.data, inspection.mimeType, studyNote);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Upstream AI vision analysis failed.';
      fs.unlinkSync(resolvedTarget);
      res.status(502).json({
        error: `AI analysis error: ${message}`,
      });
      return;
    }

    db.prepare(
      `INSERT INTO scans (
        id, user_id, original_filename, stored_filename, mime_type, file_size_bytes,
        width, height, color_channels, sha256_hash, study_note,
        analysis_status, predicted_class, confidence, probabilities_json, findings_json,
        abnormality_category, model_architecture, gradcam_available, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      scanId,
      req.user!.id,
      sanitizeFilename(parsed.file.filename),
      storedFilename,
      inspection.mimeType,
      parsed.file.data.length,
      inspection.width,
      inspection.height,
      inspection.channels,
      sha256Hash,
      studyNote,
      analysis.analysis_status,
      analysis.predicted_class,
      analysis.confidence,
      analysis.probabilities ? JSON.stringify(analysis.probabilities) : null,
      analysis.findings ? JSON.stringify(analysis.findings) : null,
      analysis.abnormality_category,
      analysis.model_architecture,
      createdAt
    );

    const saved = db
      .prepare('SELECT * FROM scans WHERE id = ? AND user_id = ?')
      .get(scanId, req.user!.id) as unknown as ScanRow;
    res.status(200).json({
      scan: serializeScan(saved),
      model_status: getModelStatusPayload(),
      validation: {
        format_verified: true,
        magic_bytes_ok: true,
        width: inspection.width,
        height: inspection.height,
        channels: inspection.channels,
        sha256: sha256Hash,
        preprocessing_target: '224x224 RGB tensor, ImageNet mean/std normalization',
      },
    });
  }
);

// Re-run AI analysis on a previously uploaded scan record (e.g., MODEL_NOT_CONFIGURED records)
app.post('/api/history/:id/analyze', requireAuth, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const row = db
    .prepare('SELECT * FROM scans WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as unknown as ScanRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Scan record not found.' });
    return;
  }

  const filePath = path.resolve(UPLOADS_DIR, path.basename(row.stored_filename));
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Stored X-ray image file not found.' });
    return;
  }

  const imageBuffer = fs.readFileSync(filePath);
  let analysis: VisionAnalysisOutput;
  try {
    analysis = await runGeminiXRayAnalysis(imageBuffer, row.mime_type, row.study_note);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream AI vision analysis failed.';
    res.status(502).json({ error: `AI analysis error: ${message}` });
    return;
  }

  db.prepare(
    `UPDATE scans
     SET analysis_status = ?,
         predicted_class = ?,
         confidence = ?,
         probabilities_json = ?,
         findings_json = ?,
         abnormality_category = ?,
         model_architecture = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    analysis.analysis_status,
    analysis.predicted_class,
    analysis.confidence,
    analysis.probabilities ? JSON.stringify(analysis.probabilities) : null,
    analysis.findings ? JSON.stringify(analysis.findings) : null,
    analysis.abnormality_category,
    analysis.model_architecture,
    id,
    req.user!.id
  );

  const updated = db
    .prepare('SELECT * FROM scans WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as unknown as ScanRow;
  res.json({ scan: serializeScan(updated), model_status: getModelStatusPayload() });
});

// Protected scan history endpoints
app.get('/api/history', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(req.user!.id) as unknown as ScanRow[];
  res.json({ items: rows.map(serializeScan), count: rows.length });
});

app.get('/api/history/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const row = db
    .prepare('SELECT * FROM scans WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as unknown as ScanRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Scan record not found.' });
    return;
  }

  res.json({ scan: serializeScan(row), model_status: getModelStatusPayload() });
});

app.delete('/api/history/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const row = db
    .prepare('SELECT id, stored_filename FROM scans WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: string; stored_filename: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Scan record not found.' });
    return;
  }

  db.prepare('DELETE FROM scans WHERE id = ? AND user_id = ?').run(id, req.user!.id);

  const filePath = path.resolve(UPLOADS_DIR, path.basename(row.stored_filename));
  if (filePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  res.json({ deleted: true, id });
});

// Authenticated private medical image retrieval (never public static files)
app.get('/api/uploads/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const row = db
    .prepare('SELECT stored_filename, mime_type FROM scans WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { stored_filename: string; mime_type: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }

  const filePath = path.resolve(UPLOADS_DIR, path.basename(row.stored_filename));
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Image file missing from storage.' });
    return;
  }

  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(filePath);
});

// Handle body-parser payload too large nicely
app.use((err: { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    res.status(413).json({ error: `Uploaded file exceeds the ${MAX_UPLOAD_MB} MB limit.` });
    return;
  }
  next(err);
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedScan AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MedScan AI server:', err);
  process.exit(1);
});
