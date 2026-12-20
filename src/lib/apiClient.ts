import { auth } from './firebase';
import {
  deleteFileFromSupabase,
  fetchFileFromSupabase,
  getSupabaseStorageStats,
  isSupabaseFileId,
  isSupabaseStorageConfigured,
  uploadFileToSupabase,
} from './supabaseStorage';

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Pengguna belum masuk ke sistem.');
  }
  return user.getIdToken();
}

export interface UploadedVaultResult {
  fileId: string;
  accessKey: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  originalName: string;
  duplicateMatch: {
    fileId: string;
    originalName: string;
    createdAt: string;
  } | null;
}

export interface UploadApiError extends Error {
  code?: 'UPLOAD_BACKEND_MISSING' | 'PAYLOAD_TOO_LARGE' | 'INVALID_RESPONSE';
}

function makeUploadError(message: string, code?: UploadApiError['code']): UploadApiError {
  const err = new Error(message) as UploadApiError;
  if (code) err.code = code;
  return err;
}

export function uploadVaultFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedVaultResult> {
  if (isSupabaseStorageConfigured()) {
    return uploadFileToSupabase(file, onProgress);
  }

  return new Promise(async (resolve, reject) => {
    try {
      const token = await getBearerToken();
      const formData = new FormData();
      formData.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files/upload', true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onload = () => {
        const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
        const rawText = (xhr.responseText || '').trim();
        const looksLikeHtml =
          contentType.includes('text/html') ||
          rawText.startsWith('<!doctype') ||
          rawText.startsWith('<!DOCTYPE') ||
          rawText.startsWith('<html');

        if (xhr.status === 413) {
          reject(
            makeUploadError(
              'Ukuran file melebihi batas unggahan server (maks. 20 MB).',
              'PAYLOAD_TOO_LARGE'
            )
          );
          return;
        }

        if (xhr.status === 404 || xhr.status === 405 || looksLikeHtml) {
          reject(
            makeUploadError(
              'Server penyimpanan file tidak tersedia pada hosting statis ini. Untuk mengaktifkan unggah file di Vercel, tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY pada Environment Variables Vercel lalu Redeploy. Anda tetap dapat menyimpan & mengajukan surat tanpa lampiran file terlebih dahulu.',
              'UPLOAD_BACKEND_MISSING'
            )
          );
          return;
        }

        try {
          const parsed = JSON.parse(rawText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            if (!parsed || typeof parsed.fileId !== 'string') {
              reject(
                makeUploadError(
                  `Server mengembalikan data tidak lengkap saat mengunggah file (HTTP ${xhr.status}).`,
                  'INVALID_RESPONSE'
                )
              );
              return;
            }
            resolve(parsed as UploadedVaultResult);
          } else {
            reject(
              makeUploadError(parsed.error || `Gagal mengunggah file (HTTP ${xhr.status}).`)
            );
          }
        } catch {
          reject(
            makeUploadError(
              `Respons server tidak berbentuk JSON (HTTP ${xhr.status}). Pastikan server unggah file atau Supabase Storage sudah aktif.`,
              'INVALID_RESPONSE'
            )
          );
        }
      };

      xhr.onerror = () => {
        reject(makeUploadError('Koneksi jaringan terputus saat mengunggah dokumen.'));
      };

      xhr.send(formData);
    } catch (err) {
      reject(err instanceof Error ? err : makeUploadError('Gagal memulai unggahan.'));
    }
  });
}

export async function fetchVaultFileBlob(fileId: string, accessKey: string): Promise<Blob> {
  if (isSupabaseFileId(fileId) && isSupabaseStorageConfigured()) {
    return fetchFileFromSupabase(fileId, accessKey);
  }
  const token = await getBearerToken();
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-File-Access-Key': accessKey,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal mengambil file dokumen.' }));
    throw new Error(err.error || 'Dokumen tidak dapat diakses.');
  }
  return res.blob();
}

export async function deleteVaultFile(fileId: string, accessKey: string): Promise<void> {
  if (isSupabaseFileId(fileId) && isSupabaseStorageConfigured()) {
    return deleteFileFromSupabase(fileId, accessKey);
  }
  const token = await getBearerToken();
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-File-Access-Key': accessKey,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal menghapus file vault.' }));
    throw new Error(err.error || 'Gagal menghapus file.');
  }
}

export async function getVaultStats(): Promise<{
  fileCount: number;
  totalBytes: number;
  storageProvider: string;
}> {
  if (isSupabaseStorageConfigured()) {
    return getSupabaseStorageStats();
  }
  const token = await getBearerToken();
  const res = await fetch('/api/files/stats', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Gagal memuat statistik penyimpanan.');
  }
  return res.json();
}

export async function getAiStatus(): Promise<{ configured: boolean; model: string }> {
  const token = await getBearerToken();
  const res = await fetch('/api/ai/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return { configured: false, model: 'gemini-4-hydrogen' };
  return res.json();
}

export interface AiExtractedLetter {
  direction?: 'incoming' | 'outgoing' | '';
  letterNumber?: string;
  letterDate?: string;
  subject?: string;
  senderName?: string;
  senderInstitution?: string;
  recipientName?: string;
  recipientInstitution?: string;
  signerName?: string;
  suggestedTypeName?: string;
  suggestedClassificationCode?: string;
  suggestedUnitCode?: string;
  suggestedPriority?: 'biasa' | 'penting' | 'segera' | 'sangat_segera' | '';
  suggestedTags?: string[];
  summary?: string;
  ocrTextExcerpt?: string;
}

export interface AiExtractContext {
  institutionName?: string;
  availableTypes?: string;
  availableClasses?: string;
  availableUnits?: string;
}

export async function extractLetterWithAi(
  file: File,
  context?: AiExtractContext
): Promise<AiExtractedLetter> {
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('file', file);
  if (context?.institutionName) formData.append('institutionName', context.institutionName);
  if (context?.availableTypes) formData.append('availableTypes', context.availableTypes);
  if (context?.availableClasses) formData.append('availableClasses', context.availableClasses);
  if (context?.availableUnits) formData.append('availableUnits', context.availableUnits);
  const res = await fetch('/api/ai/extract-letter', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Ekstraksi AI gagal diproses.');
  }
  return data.extracted as AiExtractedLetter;
}

export async function exportBackupZip(payload: {
  metadata: Record<string, unknown>;
  files: Array<{ fileId: string; accessKey: string; folderPath: string; originalName: string }>;
}): Promise<{ blob: Blob; checksum: string; fileCount: number; totalFileBytes: number }> {
  const token = await getBearerToken();
  const res = await fetch('/api/backup/export-zip', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal membuat backup ZIP.' }));
    throw new Error(err.error || 'Backup gagal.');
  }
  const checksum = res.headers.get('X-Backup-Checksum') || 'sha256-unavailable';
  const fileCount = Number(res.headers.get('X-Backup-File-Count') || '0');
  const totalFileBytes = Number(res.headers.get('X-Backup-File-Bytes') || '0');
  const blob = await res.blob();
  return { blob, checksum, fileCount, totalFileBytes };
}

export async function restoreBackupZip(file: File): Promise<{
  valid: boolean;
  checksum: string;
  metadata: Record<string, unknown>;
  restoredFiles: Record<
    string,
    { fileId: string; accessKey: string; sha256: string; sizeBytes: number }
  >;
}> {
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('backup', file);
  const res = await fetch('/api/backup/restore-zip', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Gagal membaca paket backup.');
  }
  return data;
}

export interface WaNotificationPayload {
  institutionName?: string;
  letterNumber: string;
  subject: string;
  purpose: string;
  senderName: string;
  senderUnit: string;
  senderPhone?: string;
  recipientName: string;
  recipientUnit: string;
  recipientPhone?: string;
  priority?: string;
  dueDate?: string;
  archiveLink?: string;
}

export interface WaNotificationResponse {
  configured: boolean;
  recipientResult: { ok: boolean; error?: string; reason?: string };
  senderResult: { ok: boolean; error?: string; reason?: string };
  recipientPhone: string;
  senderPhone: string;
  recipientMessage: string;
  senderMessage: string;
  recipientWaUrl: string;
  senderWaUrl: string;
}

export async function getWhatsAppStatus(): Promise<{ configured: boolean; provider: string }> {
  try {
    const token = await getBearerToken();
    const res = await fetch('/api/notifications/whatsapp/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { configured: false, provider: 'Link Langsung WhatsApp (wa.me)' };
    return res.json();
  } catch {
    return { configured: false, provider: 'Link Langsung WhatsApp (wa.me)' };
  }
}

function normalizeClientWaPhone(raw: string | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return digits.length >= 10 ? digits : '';
  if (digits.startsWith('0')) {
    const converted = `62${digits.slice(1)}`;
    return converted.length >= 10 ? converted : '';
  }
  if (digits.startsWith('8')) {
    const converted = `62${digits}`;
    return converted.length >= 10 ? converted : '';
  }
  return digits.length >= 10 ? digits : '';
}

function buildClientWaMeUrl(phone: string, text: string): string {
  const clean = normalizeClientWaPhone(phone);
  return clean
    ? `https://wa.me/${clean}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function buildLocalWaFallback(payload: WaNotificationPayload): WaNotificationResponse {
  const institutionName =
    payload.institutionName || 'Pondok Pesantren Darul Lughah Wal Karomah';
  const recipientPhone = normalizeClientWaPhone(payload.recipientPhone);
  const senderPhone = normalizeClientWaPhone(payload.senderPhone);

  const recipientMessage = [
    `*NOTIFIKASI PENGAJUAN SURAT — SI ARSIP*`,
    `_${institutionName}_`,
    ``,
    `Assalamu'alaikum Wr. Wb.`,
    `Terdapat pengajuan surat baru untuk *${payload.recipientUnit}* (${payload.recipientName}):`,
    ``,
    `• *No. Surat:* ${payload.letterNumber}`,
    `• *Perihal:* ${payload.subject}`,
    `• *Pengirim:* ${payload.senderName} (${payload.senderUnit})`,
    `• *Sifat:* ${payload.priority || 'Biasa'}`,
    payload.dueDate ? `• *Batas Tindak Lanjut:* ${payload.dueDate}` : '',
    `• *Maksud & Tujuan:* ${payload.purpose}`,
    payload.archiveLink ? `\nBuka dokumen: ${payload.archiveLink}` : '',
    ``,
    `Mohon berkenan memeriksa dan menindaklanjuti melalui sistem SI ARSIP. Wassalamu'alaikum Wr. Wb.`,
  ]
    .filter((l) => typeof l === 'string')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  const senderMessage = [
    `*BUKTI PENGAJUAN SURAT — SI ARSIP*`,
    `_${institutionName}_`,
    ``,
    `Assalamu'alaikum Wr. Wb.`,
    `Pengajuan surat Anda telah tercatat di sistem dan diteruskan ke tujuan:`,
    ``,
    `• *No. Surat:* ${payload.letterNumber}`,
    `• *Perihal:* ${payload.subject}`,
    `• *Tujuan:* ${payload.recipientUnit} (${payload.recipientName})`,
    `• *Maksud & Tujuan:* ${payload.purpose}`,
    `• *Status:* Menunggu Pemeriksaan / Tindak Lanjut`,
    payload.archiveLink ? `\nPantau status: ${payload.archiveLink}` : '',
    ``,
    `Terima kasih. Wassalamu'alaikum Wr. Wb.`,
  ]
    .filter((l) => typeof l === 'string')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  return {
    configured: false,
    recipientResult: { ok: false, reason: 'gateway_not_configured' },
    senderResult: { ok: false, reason: 'gateway_not_configured' },
    recipientPhone,
    senderPhone,
    recipientMessage,
    senderMessage,
    recipientWaUrl: buildClientWaMeUrl(recipientPhone, recipientMessage),
    senderWaUrl: buildClientWaMeUrl(senderPhone, senderMessage),
  };
}

export async function sendWhatsAppSubmissionNotifications(
  payload: WaNotificationPayload
): Promise<WaNotificationResponse> {
  try {
    const token = await getBearerToken();
    const res = await fetch('/api/notifications/whatsapp/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return buildLocalWaFallback(payload);
    }
    const data = await res.json().catch(() => null);
    if (!data || typeof data.recipientWaUrl !== 'string') {
      return buildLocalWaFallback(payload);
    }
    return data as WaNotificationResponse;
  } catch {
    return buildLocalWaFallback(payload);
  }
}

export async function resetSatkerPasswordByAdmin(
  uid: string,
  newPassword: string
): Promise<{ ok: true }> {
  const token = await getBearerToken();
  const res = await fetch('/api/admin/satker-password', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uid, newPassword }),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = (await res.text().catch(() => '')).trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    rawText.startsWith('<!doctype') ||
    rawText.startsWith('<!DOCTYPE') ||
    rawText.startsWith('<html');

  if (res.status === 404 || res.status === 405 || looksLikeHtml) {
    throw new Error(
      'Reset sandi langsung oleh Super Admin tidak tersedia di hosting statis Vercel. Untuk mereset sandi Satker yang lupa, buka Firebase Console → Authentication → Users → klik ⋮ di akun Satker → Reset password. Atau, lembaga dapat mengubah sandi sendiri lewat tombol "Ubah Sandi" di pojok kiri bawah jika masih ingat sandi lama.'
    );
  }

  let parsed: { ok?: boolean; error?: string } = {};
  try {
    parsed = JSON.parse(rawText || '{}') as { ok?: boolean; error?: string };
  } catch {
    throw new Error('Respons server reset kata sandi tidak valid.');
  }

  if (!res.ok) {
    throw new Error(parsed.error || `Gagal mereset kata sandi (HTTP ${res.status}).`);
  }
  return { ok: true };
}

