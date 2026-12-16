import { auth } from './firebase';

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

export function uploadVaultFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedVaultResult> {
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
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed as UploadedVaultResult);
          } else {
            reject(new Error(parsed.error || `Gagal mengunggah file (${xhr.status}).`));
          }
        } catch {
          reject(new Error('Respons server tidak valid saat mengunggah file.'));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Koneksi jaringan terputus saat mengunggah dokumen.'));
      };

      xhr.send(formData);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Gagal memulai unggahan.'));
    }
  });
}

export async function fetchVaultFileBlob(fileId: string, accessKey: string): Promise<Blob> {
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
  letterNumber?: string;
  letterDate?: string;
  subject?: string;
  senderName?: string;
  senderInstitution?: string;
  recipientName?: string;
  recipientInstitution?: string;
  suggestedTypeName?: string;
  suggestedClassificationCode?: string;
  suggestedTags?: string[];
  summary?: string;
  ocrTextExcerpt?: string;
}

export async function extractLetterWithAi(file: File): Promise<AiExtractedLetter> {
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('file', file);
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
