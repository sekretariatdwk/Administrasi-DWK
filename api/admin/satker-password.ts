import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'adarullughahwalkaromah@gmail.com';
const SATKER_EMAIL_REGEX = /^[a-z0-9._-]+@satker\.ppdwk\.internal$/;

interface ServerlessReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (payload: Record<string, unknown>) => void;
  setHeader: (name: string, value: string) => void;
}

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

function getAdminAuthInstance(): { auth: ReturnType<typeof getAuth> } | { error: string } {
  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) {
    return {
      error:
        'Agar Super Admin dapat mengganti sandi Satker langsung dari web Vercel, tambahkan Environment Variable FIREBASE_SERVICE_ACCOUNT_KEY di Vercel (ambil dari Firebase Console → Project Settings → Service accounts → Generate new private key), lalu Redeploy.',
    };
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    (serviceAccount as { project_id?: string }).project_id ||
    serviceAccount.projectId ||
    'thinking-ember-m5gvv';

  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: cert(serviceAccount),
        projectId,
      });

  return { auth: getAuth(app) };
}

function parseBody(body: unknown): { uid?: unknown; newPassword?: unknown } {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as { uid?: unknown; newPassword?: unknown };
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as { uid?: unknown; newPassword?: unknown };
  }
  return {};
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metode HTTP tidak diizinkan. Gunakan POST.' });
  }

  const authHeaderRaw = req.headers.authorization || req.headers.Authorization;
  const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autentikasi diperlukan (Bearer token tidak ditemukan).' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token autentikasi kosong.' });
  }

  const adminInit = getAdminAuthInstance();
  if ('error' in adminInit) {
    return res.status(503).json({
      error: adminInit.error,
      code: 'ADMIN_SDK_NOT_CONFIGURED',
    });
  }

  try {
    const decoded = await adminInit.auth.verifyIdToken(token);
    const callerEmail = String(decoded.email || '').trim().toLowerCase();
    if (decoded.email_verified !== true || callerEmail !== BOOTSTRAP_SUPER_ADMIN_EMAIL) {
      return res.status(403).json({
        error: 'Hanya Super Administrator utama yang berwenang mengatur kata sandi akun Satker.',
      });
    }

    const body = parseBody(req.body);
    const uid = String(body.uid || '').trim();
    const newPassword = String(body.newPassword || '');
    if (!uid || uid.length < 6 || uid.length > 128) {
      return res.status(400).json({ error: 'ID pengguna (UID) tidak valid.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        error: 'Kata sandi baru minimal 6 karakter dan maksimal 128 karakter.',
      });
    }

    const targetUser = await adminInit.auth.getUser(uid);
    const targetEmail = String(targetUser.email || '').trim().toLowerCase();
    if (!SATKER_EMAIL_REGEX.test(targetEmail)) {
      return res.status(400).json({
        error: 'Pengaturan kata sandi ini hanya berlaku untuk akun login Satuan Kerja (non-Google).',
      });
    }

    await adminInit.auth.updateUser(uid, { password: newPassword });
    return res.status(200).json({ ok: true, uid });
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code.includes('id-token-expired') || code.includes('argument-error')) {
      return res.status(401).json({ error: 'Sesi login tidak valid atau kedaluwarsa.' });
    }
    if (code.includes('user-not-found')) {
      return res.status(404).json({ error: 'Akun Satker tidak ditemukan di Firebase Authentication.' });
    }
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui kata sandi akun Satker.';
    return res.status(500).json({ error: msg });
  }
}
