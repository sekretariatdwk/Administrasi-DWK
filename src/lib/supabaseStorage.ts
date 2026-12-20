import type { UploadedVaultResult } from './apiClient';

const DEFAULT_BUCKET = 'simarsip-files';
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'jpg',
  'jpeg',
  'png',
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

const EXTENSION_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

function getClientConfig(): { url: string; anonKey: string; bucket: string } | null {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
  const rawKey =
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
    '';
  const rawBucket = (import.meta.env.VITE_SUPABASE_BUCKET as string | undefined)?.trim() || DEFAULT_BUCKET;

  if (!rawUrl || !rawKey) return null;
  if (rawUrl.includes('YOUR_PROJECT') || rawKey.includes('YOUR_ANON_KEY')) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const cleanUrl = parsed.origin;
    const safeBucket = rawBucket.replace(/[^a-zA-Z0-9._-]/g, '') || DEFAULT_BUCKET;
    return { url: cleanUrl, anonKey: rawKey, bucket: safeBucket };
  } catch {
    return null;
  }
}

/**
 * Legacy Supabase anon keys are JWTs (`eyJ...`) and work in both `apikey` and
 * `Authorization: Bearer`. New `sb_publishable_...` keys are NOT JWTs and must
 * only be sent in the `apikey` header (sending them as Bearer causes HTTP 401).
 */
function buildSupabaseHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { apikey: apiKey, ...(extra || {}) };
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export function isSupabaseStorageConfigured(): boolean {
  return getClientConfig() !== null;
}

export function getSupabaseBucketName(): string {
  return getClientConfig()?.bucket || DEFAULT_BUCKET;
}

export function isSupabaseFileId(fileId: string): boolean {
  return typeof fileId === 'string' && fileId.startsWith('sb_');
}

function getFileExtension(filename: string): string {
  const parts = String(filename || '').split('.');
  if (parts.length < 2) return '';
  return parts[parts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sanitizeFilename(name: string): string {
  return String(name || 'dokumen').replace(/[^a-zA-Z0-9._\-\s]/g, '_').slice(0, 180) || 'dokumen';
}

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeSha256Hex(file: File): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `sbsha_${generateRandomHex(16)}`;
}

export function buildSupabaseObjectPath(fileId: string, accessKey: string): string {
  const match = /^sb_([a-f0-9]{16,64})_([a-z0-9]{2,8})$/.exec(fileId);
  if (!match) {
    throw new Error('ID dokumen Supabase tidak valid.');
  }
  const cleanKey = String(accessKey || '').trim();
  if (!/^[a-f0-9]{16,128}$/.test(cleanKey)) {
    throw new Error('Kunci akses dokumen tidak valid.');
  }
  const ext = match[2];
  return `vault/${fileId}_${cleanKey}.${ext}`;
}

function parseSupabaseError(rawText: string, status: number, fallback: string): string {
  let msg = '';
  try {
    const parsed = JSON.parse(rawText || '{}') as { message?: string; error?: string };
    msg = parsed.message || parsed.error || '';
  } catch {
    msg = (rawText || '').slice(0, 180);
  }
  const lower = msg.toLowerCase();
  if (lower.includes('bucket not found')) {
    return `Bucket Supabase "${getSupabaseBucketName()}" tidak dapat diakses (pesan: ${msg}). Pastikan kebijakan simarsip_read_bucket pada storage.buckets sudah aktif dan nama VITE_SUPABASE_BUCKET di Vercel tepat.`;
  }
  if (status === 404) {
    return `Endpoint Supabase Storage tidak ditemukan (HTTP 404${msg ? `: ${msg}` : ''}). Pastikan VITE_SUPABASE_URL hanya berupa domain utama (contoh: https://xxxxx.supabase.co tanpa /rest/v1).`;
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('row-level security') ||
    lower.includes('violates') ||
    lower.includes('unauthorized')
  ) {
    return `Akses unggah Supabase ditolak oleh kebijakan RLS (${status}${msg ? `: ${msg}` : ''}). Jalankan skrip supabase/storage_setup.sql di SQL Editor Supabase.`;
  }
  if (status === 413 || lower.includes('payload too large') || lower.includes('maximum allowed size')) {
    return 'Ukuran file melebihi batas unggahan bucket Supabase (maks. 20 MB).';
  }
  return msg ? `Supabase Storage (${status}): ${msg}` : `${fallback} (HTTP ${status}).`;
}

export async function uploadFileToSupabase(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedVaultResult> {
  const cfg = getClientConfig();
  if (!cfg) {
    throw new Error('Konfigurasi Supabase Storage belum lengkap (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
  }

  const ext = getFileExtension(file.name);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Format file (.${ext || 'tidak dikenal'}) tidak didukung. Gunakan PDF, DOC, DOCX, XLS, XLSX, JPG, atau PNG.`
    );
  }

  const rawMime = String(file.type || '').toLowerCase();
  const resolvedMime =
    rawMime && rawMime !== 'application/octet-stream' && ALLOWED_MIME_TYPES.has(rawMime)
      ? rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime
      : EXTENSION_TO_MIME[ext] || '';

  if (!resolvedMime || !ALLOWED_MIME_TYPES.has(resolvedMime)) {
    throw new Error(`Tipe MIME (${file.type || 'kosong'}) tidak diizinkan untuk pengarsipan.`);
  }

  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    throw new Error('Ukuran file harus antara 1 byte hingga 20 MB.');
  }

  const sha256 = await computeSha256Hex(file);
  const fileId = `sb_${generateRandomHex(16)}_${ext}`;
  const accessKey = generateRandomHex(24);
  const objectPath = buildSupabaseObjectPath(fileId, accessKey);
  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${objectPath}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    const reqHeaders = buildSupabaseHeaders(cfg.anonKey, {
      'Content-Type': resolvedMime,
      'x-upsert': 'false',
    });
    for (const [k, v] of Object.entries(reqHeaders)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(parseSupabaseError(xhr.responseText, xhr.status, 'Gagal mengunggah ke Supabase Storage')));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Koneksi jaringan terputus saat mengunggah ke Supabase Storage.'));
    };

    xhr.send(file);
  });

  return {
    fileId,
    accessKey,
    sha256,
    sizeBytes: file.size,
    mimeType: resolvedMime,
    originalName: sanitizeFilename(file.name),
    duplicateMatch: null,
  };
}

export async function fetchFileFromSupabase(fileId: string, accessKey: string): Promise<Blob> {
  const cfg = getClientConfig();
  if (!cfg) {
    throw new Error('Konfigurasi Supabase Storage belum diatur pada aplikasi ini.');
  }
  const objectPath = buildSupabaseObjectPath(fileId, accessKey);
  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${objectPath}`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildSupabaseHeaders(cfg.anonKey),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(parseSupabaseError(errText, res.status, 'Gagal mengambil dokumen dari Supabase Storage'));
  }

  return res.blob();
}

export async function deleteFileFromSupabase(fileId: string, accessKey: string): Promise<void> {
  const cfg = getClientConfig();
  if (!cfg) {
    throw new Error('Konfigurasi Supabase Storage belum diatur pada aplikasi ini.');
  }
  const objectPath = buildSupabaseObjectPath(fileId, accessKey);
  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}`;

  const res = await fetch(endpoint, {
    method: 'DELETE',
    headers: buildSupabaseHeaders(cfg.anonKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: [objectPath] }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(parseSupabaseError(errText, res.status, 'Gagal menghapus dokumen di Supabase Storage'));
  }
}

export async function getSupabaseStorageStats(): Promise<{
  fileCount: number;
  totalBytes: number;
  storageProvider: string;
}> {
  const cfg = getClientConfig();
  if (!cfg) {
    throw new Error('Supabase Storage belum dikonfigurasi.');
  }
  const label = `Supabase Storage (${cfg.bucket})`;
  try {
    const endpoint = `${cfg.url}/storage/v1/object/list/${encodeURIComponent(cfg.bucket)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.anonKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        prefix: 'vault',
        limit: 1000,
        offset: 0,
      }),
    });
    if (!res.ok) {
      return { fileCount: 0, totalBytes: 0, storageProvider: label };
    }
    const items = (await res.json()) as Array<{
      id?: string | null;
      name?: string;
      metadata?: { size?: number } | null;
    }>;
    if (!Array.isArray(items)) {
      return { fileCount: 0, totalBytes: 0, storageProvider: label };
    }
    let fileCount = 0;
    let totalBytes = 0;
    for (const item of items) {
      if (!item || !item.id) continue;
      fileCount += 1;
      totalBytes += Number(item.metadata?.size || 0);
    }
    return { fileCount, totalBytes, storageProvider: label };
  } catch {
    return { fileCount: 0, totalBytes: 0, storageProvider: label };
  }
}
