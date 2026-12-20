import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import multer from 'multer';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps, getApp, cert, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId from firebase-applet-config.json (token verification works with projectId only;
// adminAuth.updateUser requires FIREBASE_SERVICE_ACCOUNT_KEY or ADC with Firebase Auth Admin role).
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'))
  : {};

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim() || '';
  if (!raw) return null;
  try {
    const jsonText = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf-8');
    const parsed = JSON.parse(jsonText) as ServiceAccount & {
      private_key?: string;
      privateKey?: string;
    };
    if (typeof parsed.private_key === 'string') {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    if (typeof parsed.privateKey === 'string') {
      parsed.privateKey = parsed.privateKey.replace(/\\n/g, '\n');
    }
    return parsed;
  } catch {
    return null;
  }
}

const serviceAccount = parseServiceAccountFromEnv();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(
      serviceAccount
        ? {
            credential: cert(serviceAccount),
            projectId:
              (serviceAccount as { project_id?: string }).project_id ||
              serviceAccount.projectId ||
              firebaseConfig.projectId,
          }
        : firebaseConfig.projectId
        ? { projectId: firebaseConfig.projectId }
        : undefined
    );
const adminAuth = getAuth(adminApp);

const VAULT_DIR = path.resolve(__dirname, 'storage', 'vault');
fs.mkdirSync(VAULT_DIR, { recursive: true });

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

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.png',
]);

const EXTENSION_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

interface VaultMeta {
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  accessKeyHash: string;
  uploadedByUid: string;
  createdAt: string;
}

interface AuthedRequest extends Request {
  firebaseUser?: DecodedIdToken;
}

function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function resolveSafeVaultPath(filename: string): string {
  const sanitized = path.basename(filename);
  const resolved = path.resolve(VAULT_DIR, sanitized);
  if (!resolved.startsWith(VAULT_DIR + path.sep)) {
    throw new Error('Invalid vault path');
  }
  return resolved;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._\-\s]/g, '_').slice(0, 180) || 'dokumen';
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Simple in-memory rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const key = `${req.firebaseUser?.uid || req.ip}:${req.path.split('/')[2] || 'api'}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu beberapa saat sebelum mencoba lagi.',
      });
    }
    bucket.count += 1;
    return next();
  };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autentikasi diperlukan (Bearer token tidak ditemukan).' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token autentikasi kosong.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const isSatkerEmail =
      typeof decoded.email === 'string' &&
      /^[a-z0-9._-]+@satker\.ppdwk\.internal$/.test(decoded.email.toLowerCase());
    if (!decoded.email_verified && !isSatkerEmail) {
      return res.status(403).json({ error: 'Email akun belum terverifikasi.' });
    }
    req.firebaseUser = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Sesi login tidak valid atau kedaluwarsa.' });
  }
}

function readAllVaultMeta(): VaultMeta[] {
  const files = fs.readdirSync(VAULT_DIR);
  const metas: VaultMeta[] = [];
  for (const f of files) {
    if (!f.endsWith('.meta.json')) continue;
    try {
      const fullPath = resolveSafeVaultPath(f);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as VaultMeta;
      metas.push(parsed);
    } catch {
      // skip corrupt metadata
    }
  }
  return metas;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '25mb' }));

  function getServerSupabaseConfig(): { url: string; serviceKey: string; bucket: string } | null {
    const rawUrl = process.env.SUPABASE_URL?.trim() || '';
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const bucket = (process.env.SUPABASE_BUCKET?.trim() || 'simarsip-files').replace(
      /[^a-zA-Z0-9._-]/g,
      ''
    );
    if (!rawUrl || !serviceKey) return null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      return { url: parsed.origin, serviceKey, bucket: bucket || 'simarsip-files' };
    } catch {
      return null;
    }
  }

  function buildServerSupabasePath(fileId: string, accessKey: string): string | null {
    const match = /^sb_([a-f0-9]{16,64})_([a-z0-9]{2,8})$/.exec(fileId);
    const cleanKey = String(accessKey || '').trim();
    if (!match || !/^[a-f0-9]{16,128}$/.test(cleanKey)) return null;
    return `vault/${fileId}_${cleanKey}.${match[2]}`;
  }

  function buildServerSupabaseHeaders(
    serviceKey: string,
    extra?: Record<string, string>
  ): Record<string, string> {
    const headers: Record<string, string> = { apikey: serviceKey, ...(extra || {}) };
    if (serviceKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${serviceKey}`;
    }
    return headers;
  }

  app.get('/api/health', (_req, res) => {
    const sb = getServerSupabaseConfig();
    res.json({
      status: 'ok',
      service: 'simarsip-server',
      storageMode: sb ? 'supabase' : 'local_vault',
    });
  });

  // Upload a document into Supabase Storage (when configured) or the private local vault
  app.post(
    '/api/files/upload',
    requireFirebaseAuth,
    rateLimit(60, 60_000),
    upload.single('file'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          return res.status(400).json({ error: 'File dokumen tidak ditemukan dalam permintaan.' });
        }
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) {
          return res.status(400).json({
            error: `Format file (${ext || 'tidak dikenal'}) tidak didukung. Gunakan PDF, DOC, DOCX, XLS, XLSX, JPG, atau PNG.`,
          });
        }
        const rawMime = String(file.mimetype || '').toLowerCase();
        const resolvedMime =
          rawMime && rawMime !== 'application/octet-stream' && ALLOWED_MIME_TYPES.has(rawMime)
            ? rawMime
            : EXTENSION_TO_MIME[ext] || '';
        if (!resolvedMime || !ALLOWED_MIME_TYPES.has(resolvedMime)) {
          return res.status(400).json({
            error: `Tipe MIME (${file.mimetype || 'kosong'}) tidak diizinkan untuk pengarsipan.`,
          });
        }
        if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
          return res.status(400).json({ error: 'Ukuran file harus antara 1 byte hingga 20 MB.' });
        }

        const normalizedMime = resolvedMime === 'image/jpg' ? 'image/jpeg' : resolvedMime;
        const sha256 = sha256Hex(file.buffer);
        const sb = getServerSupabaseConfig();

        if (sb) {
          const extClean = ext.replace(/^\./, '');
          const fileId = `sb_${crypto.randomUUID().replace(/-/g, '')}_${extClean}`;
          const accessKey = crypto.randomBytes(24).toString('hex');
          const objectPath = buildServerSupabasePath(fileId, accessKey);
          if (!objectPath) {
            return res.status(500).json({ error: 'Gagal menyusun path objek Supabase.' });
          }

          const uploadRes = await fetch(
            `${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}/${objectPath}`,
            {
              method: 'POST',
              headers: buildServerSupabaseHeaders(sb.serviceKey, {
                'Content-Type': normalizedMime,
                'x-upsert': 'false',
              }),
              body: new Uint8Array(file.buffer),
              signal: AbortSignal.timeout(30_000),
            }
          );

          if (!uploadRes.ok) {
            const errText = await uploadRes.text().catch(() => '');
            return res.status(502).json({
              error: `Gagal menyimpan ke Supabase Storage (HTTP ${uploadRes.status}): ${errText.slice(0, 180)}`,
            });
          }

          return res.status(201).json({
            fileId,
            accessKey,
            sha256,
            sizeBytes: file.size,
            mimeType: normalizedMime,
            originalName: sanitizeFilename(file.originalname),
            duplicateMatch: null,
          });
        }

        const existingMetas = readAllVaultMeta();
        const duplicate = existingMetas.find((m) => m.sha256 === sha256);

        const fileId = `file_${crypto.randomUUID().replace(/-/g, '')}`;
        const accessKey = crypto.randomBytes(24).toString('hex');
        const accessKeyHash = sha256Hex(accessKey);

        fs.mkdirSync(VAULT_DIR, { recursive: true });
        const binPath = resolveSafeVaultPath(`${fileId}.bin`);
        const metaPath = resolveSafeVaultPath(`${fileId}.meta.json`);

        const meta: VaultMeta = {
          fileId,
          originalName: sanitizeFilename(file.originalname),
          mimeType: normalizedMime,
          sizeBytes: file.size,
          sha256,
          accessKeyHash,
          uploadedByUid: req.firebaseUser!.uid,
          createdAt: new Date().toISOString(),
        };

        fs.writeFileSync(binPath, file.buffer);
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

        return res.status(201).json({
          fileId,
          accessKey,
          sha256,
          sizeBytes: meta.sizeBytes,
          mimeType: meta.mimeType,
          originalName: meta.originalName,
          duplicateMatch: duplicate
            ? { fileId: duplicate.fileId, originalName: duplicate.originalName, createdAt: duplicate.createdAt }
            : null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal mengunggah dokumen.';
        return res.status(500).json({ error: message });
      }
    }
  );

  // Vault storage summary
  app.get('/api/files/stats', requireFirebaseAuth, rateLimit(60, 60_000), async (_req, res) => {
    try {
      const sb = getServerSupabaseConfig();
      const metas = readAllVaultMeta();
      let fileCount = metas.length;
      let totalBytes = metas.reduce((acc, item) => acc + (item.sizeBytes || 0), 0);

      if (sb) {
        const listRes = await fetch(
          `${sb.url}/storage/v1/object/list/${encodeURIComponent(sb.bucket)}`,
          {
            method: 'POST',
            headers: buildServerSupabaseHeaders(sb.serviceKey, {
              'Content-Type': 'application/json',
            }),
            body: JSON.stringify({ prefix: 'vault', limit: 1000, offset: 0 }),
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (listRes.ok) {
          const items = (await listRes.json()) as Array<{
            id?: string | null;
            metadata?: { size?: number } | null;
          }>;
          if (Array.isArray(items)) {
            for (const item of items) {
              if (!item || !item.id) continue;
              fileCount += 1;
              totalBytes += Number(item.metadata?.size || 0);
            }
          }
        }
        return res.json({
          fileCount,
          totalBytes,
          storageProvider: `Supabase Storage (${sb.bucket})`,
        });
      }

      return res.json({
        fileCount,
        totalBytes,
        storageProvider: 'Penyimpanan Objek Privat Server (SIMARSIP Vault)',
      });
    } catch {
      return res.status(500).json({ error: 'Gagal membaca statistik penyimpanan.' });
    }
  });

  // Retrieve private file (requires Firebase ID token + document accessKey from Firestore)
  app.get('/api/files/:fileId', requireFirebaseAuth, rateLimit(120, 60_000), async (req, res) => {
    try {
      const fileId = req.params.fileId;
      if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(fileId)) {
        return res.status(400).json({ error: 'ID file tidak valid.' });
      }
      const accessKey = String(req.headers['x-file-access-key'] || '');
      if (!accessKey) {
        return res.status(403).json({ error: 'Kunci akses dokumen tidak disertakan.' });
      }

      if (fileId.startsWith('sb_')) {
        const sb = getServerSupabaseConfig();
        if (!sb) {
          return res.status(503).json({
            error: 'Supabase Storage belum dikonfigurasi pada server.',
          });
        }
        const objectPath = buildServerSupabasePath(fileId, accessKey);
        if (!objectPath) {
          return res.status(403).json({ error: 'Kunci akses atau ID dokumen Supabase tidak valid.' });
        }
        const sbRes = await fetch(
          `${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}/${objectPath}`,
          {
            method: 'GET',
            headers: buildServerSupabaseHeaders(sb.serviceKey),
            signal: AbortSignal.timeout(30_000),
          }
        );
        if (!sbRes.ok) {
          return res.status(sbRes.status === 404 ? 404 : 403).json({
            error: 'Dokumen tidak ditemukan atau akses ditolak di Supabase Storage.',
          });
        }
        const contentType = sbRes.headers.get('content-type') || 'application/octet-stream';
        const arrayBuf = await sbRes.arrayBuffer();
        const isDownload = req.query.download === '1';
        res.setHeader('Content-Type', contentType);
        res.setHeader(
          'Content-Disposition',
          `${isDownload ? 'attachment' : 'inline'}; filename="${sanitizeFilename(fileId)}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(Buffer.from(arrayBuf));
      }

      const metaPath = resolveSafeVaultPath(`${fileId}.meta.json`);
      const binPath = resolveSafeVaultPath(`${fileId}.bin`);
      if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
        return res.status(404).json({ error: 'Dokumen fisik tidak ditemukan di penyimpanan.' });
      }

      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as VaultMeta;
      const providedHash = sha256Hex(accessKey);
      if (!safeEqualHex(providedHash, meta.accessKeyHash)) {
        return res.status(403).json({ error: 'Kunci akses dokumen tidak sesuai.' });
      }

      const isDownload = req.query.download === '1';
      res.setHeader('Content-Type', meta.mimeType);
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${sanitizeFilename(meta.originalName)}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.sendFile(binPath);
    } catch {
      return res.status(500).json({ error: 'Gagal mengambil dokumen.' });
    }
  });

  // Delete file (rollback orphan cleanup or super admin purge)
  app.delete('/api/files/:fileId', requireFirebaseAuth, rateLimit(40, 60_000), async (req, res) => {
    try {
      const fileId = req.params.fileId;
      if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(fileId)) {
        return res.status(400).json({ error: 'ID file tidak valid.' });
      }
      const accessKey = String(req.headers['x-file-access-key'] || '');

      if (fileId.startsWith('sb_')) {
        const sb = getServerSupabaseConfig();
        if (!sb) {
          return res.status(503).json({ error: 'Supabase Storage belum dikonfigurasi pada server.' });
        }
        const objectPath = buildServerSupabasePath(fileId, accessKey);
        if (!objectPath) {
          return res.status(403).json({ error: 'Akses penghapusan ditolak.' });
        }
        const delRes = await fetch(
          `${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}`,
          {
            method: 'DELETE',
            headers: buildServerSupabaseHeaders(sb.serviceKey, {
              'Content-Type': 'application/json',
            }),
            body: JSON.stringify({ prefixes: [objectPath] }),
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (!delRes.ok) {
          return res.status(502).json({ error: 'Gagal menghapus dokumen di Supabase Storage.' });
        }
        return res.json({ deleted: true, fileId });
      }

      const metaPath = resolveSafeVaultPath(`${fileId}.meta.json`);
      const binPath = resolveSafeVaultPath(`${fileId}.bin`);
      if (!fs.existsSync(metaPath)) {
        return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      }
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as VaultMeta;
      if (!accessKey || !safeEqualHex(sha256Hex(accessKey), meta.accessKeyHash)) {
        return res.status(403).json({ error: 'Akses penghapusan ditolak.' });
      }
      if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      return res.json({ deleted: true, fileId });
    } catch {
      return res.status(500).json({ error: 'Gagal menghapus dokumen dari vault.' });
    }
  });

  // Export complete ZIP backup (metadata + digital files organized in virtual folder hierarchy)
  app.post('/api/backup/export-zip', requireFirebaseAuth, rateLimit(10, 60_000), async (req, res) => {
    try {
      const { metadata, files } = req.body as {
        metadata: Record<string, unknown>;
        files: Array<{ fileId: string; accessKey: string; folderPath: string; originalName: string }>;
      };
      if (!metadata || !Array.isArray(files)) {
        return res.status(400).json({ error: 'Payload backup tidak lengkap.' });
      }

      const zip = new JSZip();
      zip.file('metadata.json', JSON.stringify(metadata, null, 2));

      let packagedCount = 0;
      let totalFileBytes = 0;
      const sb = getServerSupabaseConfig();

      for (const item of files) {
        if (!item.fileId || !/^[a-zA-Z0-9_\-]{6,128}$/.test(item.fileId) || !item.accessKey) {
          continue;
        }
        const safeFolder = (item.folderPath || 'Arsip')
          .split('/')
          .map((seg) => sanitizeFilename(seg))
          .filter(Boolean)
          .join('/');

        if (item.fileId.startsWith('sb_')) {
          if (!sb) continue;
          const objectPath = buildServerSupabasePath(item.fileId, item.accessKey);
          if (!objectPath) continue;
          const sbRes = await fetch(
            `${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}/${objectPath}`,
            {
              method: 'GET',
              headers: buildServerSupabaseHeaders(sb.serviceKey),
              signal: AbortSignal.timeout(20_000),
            }
          ).catch(() => null);
          if (!sbRes || !sbRes.ok) continue;
          const buf = Buffer.from(await sbRes.arrayBuffer());
          const safeFileName = `${item.fileId}_${sanitizeFilename(item.originalName || item.fileId)}`;
          zip.file(`dokumen/${safeFolder}/${safeFileName}`, buf);
          packagedCount += 1;
          totalFileBytes += buf.length;
          continue;
        }

        const metaPath = resolveSafeVaultPath(`${item.fileId}.meta.json`);
        const binPath = resolveSafeVaultPath(`${item.fileId}.bin`);
        if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) continue;

        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as VaultMeta;
        if (!safeEqualHex(sha256Hex(item.accessKey), meta.accessKeyHash)) continue;

        const buf = fs.readFileSync(binPath);
        const safeFileName = `${item.fileId}_${sanitizeFilename(item.originalName || meta.originalName)}`;
        zip.file(`dokumen/${safeFolder}/${safeFileName}`, buf);
        packagedCount += 1;
        totalFileBytes += buf.length;
      }

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const checksum = sha256Hex(zipBuffer);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="SIMARSIP_Backup_${new Date().toISOString().slice(0, 10)}.zip"`);
      res.setHeader('X-Backup-Checksum', checksum);
      res.setHeader('X-Backup-File-Count', String(packagedCount));
      res.setHeader('X-Backup-File-Bytes', String(totalFileBytes));
      res.setHeader('Access-Control-Expose-Headers', 'X-Backup-Checksum, X-Backup-File-Count, X-Backup-File-Bytes');
      return res.send(zipBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat paket backup.';
      return res.status(500).json({ error: message });
    }
  });

  // Restore files from a backup ZIP package
  app.post(
    '/api/backup/restore-zip',
    requireFirebaseAuth,
    rateLimit(5, 60_000),
    upload.single('backup'),
    async (req: AuthedRequest, res: Response) => {
      try {
        if (!req.file) {
          return res.status(400).json({ error: 'File ZIP backup tidak ditemukan.' });
        }
        const zip = await JSZip.loadAsync(req.file.buffer);
        const metaEntry = zip.file('metadata.json');
        if (!metaEntry) {
          return res.status(400).json({ error: 'Paket backup tidak valid: metadata.json tidak ditemukan.' });
        }
        const metadataRaw = await metaEntry.async('string');
        const metadata = JSON.parse(metadataRaw);
        const checksum = sha256Hex(req.file.buffer);

        const restoredFiles: Record<
          string,
          { fileId: string; accessKey: string; sha256: string; sizeBytes: number }
        > = {};

        const entries = Object.keys(zip.files);
        for (const entryPath of entries) {
          if (!entryPath.startsWith('dokumen/') || zip.files[entryPath].dir) continue;
          const baseName = path.basename(entryPath);
          const sepIdx = baseName.indexOf('_');
          if (sepIdx <= 0) continue;
          const oldFileId = baseName.slice(0, sepIdx);
          const originalName = sanitizeFilename(baseName.slice(sepIdx + 1));
          const ext = path.extname(originalName).toLowerCase();
          if (!ALLOWED_EXTENSIONS.has(ext)) continue;

          const buf = await zip.files[entryPath].async('nodebuffer');
          if (buf.length === 0 || buf.length > MAX_FILE_BYTES) continue;

          const newFileId = `file_${crypto.randomUUID().replace(/-/g, '')}`;
          const newAccessKey = crypto.randomBytes(24).toString('hex');
          const sha256 = sha256Hex(buf);

          const mimeGuess =
            ext === '.pdf'
              ? 'application/pdf'
              : ext === '.png'
              ? 'image/png'
              : ext === '.jpg' || ext === '.jpeg'
              ? 'image/jpeg'
              : ext === '.docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : ext === '.doc'
              ? 'application/msword'
              : ext === '.xlsx'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'application/vnd.ms-excel';

          const meta: VaultMeta = {
            fileId: newFileId,
            originalName,
            mimeType: mimeGuess,
            sizeBytes: buf.length,
            sha256,
            accessKeyHash: sha256Hex(newAccessKey),
            uploadedByUid: req.firebaseUser!.uid,
            createdAt: new Date().toISOString(),
          };
          fs.writeFileSync(resolveSafeVaultPath(`${newFileId}.bin`), buf);
          fs.writeFileSync(resolveSafeVaultPath(`${newFileId}.meta.json`), JSON.stringify(meta, null, 2));

          restoredFiles[oldFileId] = {
            fileId: newFileId,
            accessKey: newAccessKey,
            sha256,
            sizeBytes: buf.length,
          };
        }

        return res.json({
          valid: true,
          checksum,
          metadata,
          restoredFiles,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memvalidasi paket backup.';
        return res.status(400).json({ error: message });
      }
    }
  );

  // Check Gemini AI availability without leaking secrets
  app.get('/api/ai/status', requireFirebaseAuth, (_req, res) => {
    const key = process.env.GEMINI_API_KEY;
    const configured = Boolean(key && key.trim() && key !== 'MY_GEMINI_API_KEY');
    res.json({ configured, model: 'gemini-4-hydrogen' });
  });

  // Optional Gemini AI document extraction & OCR indexing
  app.post(
    '/api/ai/extract-letter',
    requireFirebaseAuth,
    rateLimit(20, 60_000),
    upload.single('file'),
    async (req: AuthedRequest, res: Response) => {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || !apiKey.trim() || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          error:
            'Layanan AI belum dikonfigurasi. Atur GEMINI_API_KEY pada panel Settings > Secrets untuk mengaktifkan ekstraksi dokumen otomatis.',
        });
      }

      try {
        const file = req.file;
        if (!file) {
          return res.status(400).json({ error: 'Unggah file gambar atau PDF surat terlebih dahulu.' });
        }
        const supportedForAi = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']);
        if (!supportedForAi.has(file.mimetype)) {
          return res.status(400).json({
            error: 'Ekstraksi AI mendukung dokumen PDF, JPG, atau PNG.',
          });
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const base64Data = file.buffer.toString('base64');
        const mimeType = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
        const inputBlock =
          mimeType === 'application/pdf'
            ? ({ type: 'document', mime_type: 'application/pdf', data: base64Data } as const)
            : ({ type: 'image', mime_type: mimeType, data: base64Data } as const);

        const institutionName = String(req.body?.institutionName || 'Pondok Pesantren Darul Lughah Wal Karomah').slice(0, 180);
        const availableTypes = String(req.body?.availableTypes || '').slice(0, 800);
        const availableClasses = String(req.body?.availableClasses || '').slice(0, 800);
        const availableUnits = String(req.body?.availableUnits || '').slice(0, 800);

        const contextLines = [
          `Nama lembaga pengguna sistem: ${institutionName}.`,
          'Tentukan field "direction": isi "outgoing" jika kop/pengirim surat berasal dari lembaga pengguna, atau "incoming" jika surat ditujukan kepada lembaga pengguna. Jika tidak yakin, isi "".',
          availableTypes ? `Daftar jenis surat yang tersedia (pilih paling cocok untuk suggestedTypeName): ${availableTypes}.` : '',
          availableClasses ? `Daftar kode klasifikasi yang tersedia (pilih kodenya saja untuk suggestedClassificationCode): ${availableClasses}.` : '',
          availableUnits ? `Daftar unit kerja yang tersedia (pilih kodenya saja untuk suggestedUnitCode): ${availableUnits}.` : '',
          'Tentukan "suggestedPriority": salah satu dari "biasa", "penting", "segera", "sangat_segera".',
        ]
          .filter(Boolean)
          .join('\n');

        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          store: false,
          system_instruction:
            'Anda adalah asisten ahli administrasi persuratan dan kearsipan Indonesia. Ekstrak metadata surat resmi secara akurat dalam Bahasa Indonesia. Jika suatu informasi tidak tercantum jelas pada dokumen, kembalikan string kosong.',
          input: [
            inputBlock,
            {
              type: 'text',
              text: `${contextLines}\n\nAnalisis dokumen surat ini dan ekstrak nomor surat (letterNumber), tanggal surat (letterDate format YYYY-MM-DD jika terdeteksi), perihal (subject), nama pengirim (senderName), instansi pengirim (senderInstitution), nama penerima/tujuan (recipientName), instansi tujuan (recipientInstitution), nama penandatangan (signerName), arah surat (direction), saran jenis surat (suggestedTypeName), saran kode klasifikasi (suggestedClassificationCode), saran kode unit kerja (suggestedUnitCode), saran tingkat kepentingan (suggestedPriority), maksimal 5 kata kunci tag (suggestedTags), ringkasan 2 kalimat isi surat (summary), serta kutipan teks OCR penting untuk indeks pencarian (ocrTextExcerpt).`,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                direction: { type: 'string' },
                letterNumber: { type: 'string' },
                letterDate: { type: 'string' },
                subject: { type: 'string' },
                senderName: { type: 'string' },
                senderInstitution: { type: 'string' },
                recipientName: { type: 'string' },
                recipientInstitution: { type: 'string' },
                signerName: { type: 'string' },
                suggestedTypeName: { type: 'string' },
                suggestedClassificationCode: { type: 'string' },
                suggestedUnitCode: { type: 'string' },
                suggestedPriority: { type: 'string' },
                suggestedTags: { type: 'array', items: { type: 'string' } },
                summary: { type: 'string' },
                ocrTextExcerpt: { type: 'string' },
              },
              required: ['subject', 'summary', 'ocrTextExcerpt'],
            },
          },
        });

        const rawJson = interaction.output_text?.trim() || '{}';
        const extracted = JSON.parse(rawJson);
        return res.json({ extracted });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memproses dokumen dengan AI.';
        return res.status(502).json({ error: `Kesalahan layanan AI: ${message}` });
      }
    }
  );

  // Helper to normalize Indonesian WhatsApp numbers (08xx -> 628xx)
  function normalizeWaPhone(raw: unknown): string {
    const digits = String(raw || '').replace(/[^\d]/g, '');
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

  function buildWaMeUrl(phone: string, text: string): string {
    const clean = normalizeWaPhone(phone);
    if (!clean) return `https://wa.me/?text=${encodeURIComponent(text)}`;
    return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
  }

  function getWaGatewayConfig(): { configured: boolean; token: string; apiUrl: string; provider: string } {
    const token = process.env.WA_API_TOKEN?.trim() || '';
    const apiUrl = process.env.WA_API_URL?.trim() || '';
    if (!token || !apiUrl) {
      return {
        configured: false,
        token: '',
        apiUrl: '',
        provider: 'Link Langsung WhatsApp (wa.me)',
      };
    }
    try {
      const parsed = new URL(apiUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return {
          configured: false,
          token: '',
          apiUrl: '',
          provider: 'Link Langsung WhatsApp (wa.me)',
        };
      }
      return {
        configured: true,
        token,
        apiUrl: parsed.toString(),
        provider: `Gateway Otomatis (${parsed.hostname})`,
      };
    } catch {
      return {
        configured: false,
        token: '',
        apiUrl: '',
        provider: 'Link Langsung WhatsApp (wa.me)',
      };
    }
  }

  async function sendViaWaGateway(targetPhone: string, message: string): Promise<{ ok: boolean; error?: string }> {
    const cfg = getWaGatewayConfig();
    if (!cfg.configured) {
      return { ok: false, error: 'WA_API_TOKEN atau WA_API_URL belum dikonfigurasi di server.' };
    }
    const clean = normalizeWaPhone(targetPhone);
    if (!clean) return { ok: false, error: 'Nomor WhatsApp tujuan tidak valid atau kosong.' };
    try {
      const response = await fetch(cfg.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: cfg.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: clean,
          message,
          countryCode: '62',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        return { ok: false, error: `Gateway HTTP ${response.status}: ${errText.slice(0, 120)}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghubungi gateway WA.' };
    }
  }

  // WhatsApp gateway status (no secrets exposed)
  app.get('/api/notifications/whatsapp/status', requireFirebaseAuth, (_req, res) => {
    const cfg = getWaGatewayConfig();
    return res.json({ configured: cfg.configured, provider: cfg.provider });
  });

  // Send letter submission notifications via WhatsApp to BOTH recipient and sender
  app.post(
    '/api/notifications/whatsapp/send',
    requireFirebaseAuth,
    rateLimit(30, 60_000),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body || {};
        const institutionName = String(
          body.institutionName || 'Pondok Pesantren Darul Lughah Wal Karomah'
        ).slice(0, 160);
        const letterNumber = String(body.letterNumber || '-').slice(0, 160);
        const subject = String(body.subject || '-').slice(0, 300);
        const purpose = String(body.purpose || '-').slice(0, 800);
        const senderName = String(body.senderName || req.firebaseUser?.name || 'Pengirim').slice(0, 120);
        const senderUnit = String(body.senderUnit || '-').slice(0, 160);
        const senderPhone = normalizeWaPhone(body.senderPhone);
        const recipientName = String(body.recipientName || 'Penerima').slice(0, 120);
        const recipientUnit = String(body.recipientUnit || '-').slice(0, 160);
        const recipientPhone = normalizeWaPhone(body.recipientPhone);
        const priority = String(body.priority || 'Biasa').slice(0, 40);
        const dueDate = String(body.dueDate || '').slice(0, 32);
        const archiveLink = String(body.archiveLink || '').slice(0, 300);

        const recipientMessage = [
          `*NOTIFIKASI PENGAJUAN SURAT — SI ARSIP*`,
          `_${institutionName}_`,
          ``,
          `Assalamu'alaikum Wr. Wb.`,
          `Terdapat pengajuan surat baru untuk *${recipientUnit}* (${recipientName}):`,
          ``,
          `• *No. Surat:* ${letterNumber}`,
          `• *Perihal:* ${subject}`,
          `• *Pengirim:* ${senderName} (${senderUnit})`,
          `• *Sifat:* ${priority}`,
          dueDate ? `• *Batas Tindak Lanjut:* ${dueDate}` : '',
          `• *Maksud & Tujuan:* ${purpose}`,
          archiveLink ? `\nBuka dokumen: ${archiveLink}` : '',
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
          `• *No. Surat:* ${letterNumber}`,
          `• *Perihal:* ${subject}`,
          `• *Tujuan:* ${recipientUnit} (${recipientName})`,
          `• *Maksud & Tujuan:* ${purpose}`,
          `• *Status:* Menunggu Pemeriksaan / Tindak Lanjut`,
          archiveLink ? `\nPantau status: ${archiveLink}` : '',
          ``,
          `Terima kasih. Wassalamu'alaikum Wr. Wb.`,
        ]
          .filter((l) => l !== undefined)
          .join('\n')
          .replace(/\n{3,}/g, '\n\n');

        const recipientWaUrl = buildWaMeUrl(recipientPhone, recipientMessage);
        const senderWaUrl = buildWaMeUrl(senderPhone, senderMessage);
        const gatewayConfigured = getWaGatewayConfig().configured;

        if (!gatewayConfigured) {
          return res.json({
            configured: false,
            recipientResult: { ok: false, reason: 'gateway_not_configured' },
            senderResult: { ok: false, reason: 'gateway_not_configured' },
            recipientPhone,
            senderPhone,
            recipientMessage,
            senderMessage,
            recipientWaUrl,
            senderWaUrl,
          });
        }

        const [recipientResult, senderResult] = await Promise.all([
          recipientPhone
            ? sendViaWaGateway(recipientPhone, recipientMessage)
            : Promise.resolve({ ok: false, error: 'Nomor WA penerima belum diatur.' }),
          senderPhone
            ? sendViaWaGateway(senderPhone, senderMessage)
            : Promise.resolve({ ok: false, error: 'Nomor WA pengirim belum diatur.' }),
        ]);

        return res.json({
          configured: true,
          recipientResult,
          senderResult,
          recipientPhone,
          senderPhone,
          recipientMessage,
          senderMessage,
          recipientWaUrl,
          senderWaUrl,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memproses notifikasi WhatsApp.';
        return res.status(500).json({ error: message });
      }
    }
  );

  // Super Admin password reset for Satker accounts (requires Firebase Admin SDK credentials on server)
  app.post(
    '/api/admin/satker-password',
    requireFirebaseAuth,
    rateLimit(20, 60_000),
    async (req: AuthedRequest, res: Response) => {
      try {
        const callerEmail = String(req.firebaseUser?.email || '').trim().toLowerCase();
        if (
          req.firebaseUser?.email_verified !== true ||
          callerEmail !== 'adarullughahwalkaromah@gmail.com'
        ) {
          return res.status(403).json({
            error: 'Hanya Super Administrator utama yang berwenang mereset kata sandi akun Satker.',
          });
        }

        const uid = String(req.body?.uid || '').trim();
        const newPassword = String(req.body?.newPassword || '');
        if (!uid || uid.length < 6 || uid.length > 128) {
          return res.status(400).json({ error: 'ID pengguna (UID) tidak valid.' });
        }
        if (newPassword.length < 6 || newPassword.length > 128) {
          return res.status(400).json({
            error: 'Kata sandi baru minimal 6 karakter dan maksimal 128 karakter.',
          });
        }

        const targetUser = await adminAuth.getUser(uid);
        const targetEmail = String(targetUser.email || '').trim().toLowerCase();
        if (!/^[a-z0-9._-]+@satker\.ppdwk\.internal$/.test(targetEmail)) {
          return res.status(400).json({
            error: 'Reset kata sandi hanya berlaku untuk akun login Satuan Kerja (non-Google).',
          });
        }

        await adminAuth.updateUser(uid, { password: newPassword });
        return res.json({ ok: true, uid });
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const msg = err instanceof Error ? err.message : 'Gagal mereset kata sandi akun Satker.';
        if (
          code.includes('insufficient-permission') ||
          msg.includes('default credentials') ||
          msg.includes('Could not load the default credentials')
        ) {
          return res.status(503).json({
            code: 'ADMIN_SDK_NOT_CONFIGURED',
            error:
              'Agar Super Admin bisa mengubah sandi Satker langsung dari web ini, tambahkan secret FIREBASE_SERVICE_ACCOUNT_KEY (diambil dari Firebase Console → Project Settings → Service accounts → Generate new private key), lalu jalankan ulang server / redeploy.',
          });
        }
        return res.status(500).json({ error: msg });
      }
    }
  );

  // Return JSON 404 for unknown /api/* routes instead of HTML fallback
  app.all('/api/*', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // JSON error handler for Multer & API errors (prevents HTML error pages on upload failures)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      return next(err);
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'Ukuran file terlalu besar. Maksimal 20 MB per dokumen.',
        });
      }
      return res.status(400).json({
        error: `Gagal memproses file unggahan: ${err.message}`,
      });
    }
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.';
    return res.status(500).json({ error: msg });
  });

  // Vite middleware for dev, static dist for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SIMARSIP server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
