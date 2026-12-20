import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SATKER_EMAIL_DOMAIN = 'satker.ppdwk.internal';
const SATKER_EMAIL_REGEX = /^[a-z0-9._-]+@satker\.ppdwk\.internal$/;

/**
 * Converts an official Satker code (e.g. "PP.DWK", "MTs.DWK", "PW.2.DWK")
 * into a deterministic internal Firebase Auth identifier so Satker users
 * can log in strictly by selecting their Satker + password without an email.
 */
export function satkerCodeToInternalEmail(code: string): string {
  const slug = String(code || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/\.+/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '');
  if (!slug) {
    throw new Error('Kode Satuan Kerja tidak valid.');
  }
  return `${slug}@${SATKER_EMAIL_DOMAIN}`;
}

export function isSatkerInternalEmail(email: string | undefined | null): boolean {
  return typeof email === 'string' && SATKER_EMAIL_REGEX.test(email.trim().toLowerCase());
}

export function formatSatkerAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (code.includes('operation-not-allowed') || msg.includes('operation-not-allowed')) {
    return 'Login Kata Sandi (Email/Password) belum diaktifkan di Firebase Console. Buka Firebase Console → Authentication → Sign-in method → aktifkan Email/Password.';
  }
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found') ||
    msg.includes('invalid-credential')
  ) {
    return 'Akun Satker belum dibuat atau kata sandi salah. Hubungi Super Administrator untuk membuat/mereset akun Satker Anda.';
  }
  if (code.includes('email-already-in-use') || msg.includes('email-already-in-use')) {
    return 'Akun login untuk Satker ini sudah terdaftar di Firebase. Periksa daftar pengguna di bawah.';
  }
  if (code.includes('weak-password') || msg.includes('weak-password')) {
    return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
  }
  if (code.includes('too-many-requests') || msg.includes('too-many-requests')) {
    return 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa saat sebelum mencoba lagi.';
  }
  if (code.includes('unauthorized-domain') || msg.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';
    return `Domain "${host}" belum diizinkan di Firebase Authentication (Authorized domains).`;
  }
  return msg || 'Gagal memproses autentikasi Satker.';
}

export async function signInWithSatkerAccount(
  primaryAuth: ReturnType<typeof getAuth>,
  satkerCode: string,
  password: string
): Promise<void> {
  const internalEmail = satkerCodeToInternalEmail(satkerCode);
  if (!password || password.length < 6) {
    throw new Error('Masukkan kata sandi akun Satker (minimal 6 karakter).');
  }
  await signInWithEmailAndPassword(primaryAuth, internalEmail, password);
}

/**
 * Provisions a new Firebase Auth account for a Satker using a temporary secondary
 * FirebaseApp instance so the currently logged-in Super Admin session is never replaced.
 */
export async function createSatkerAuthAccount(
  satkerCode: string,
  password: string
): Promise<{ uid: string; email: string }> {
  const internalEmail = satkerCodeToInternalEmail(satkerCode);
  if (!password || password.length < 6) {
    throw new Error('Kata sandi akun Satker minimal 6 karakter.');
  }

  const secondaryName = 'satker-provisioner';
  let secondaryApp: FirebaseApp | undefined = getApps().find((a) => a.name === secondaryName);
  const createdHere = !secondaryApp;
  if (!secondaryApp) {
    secondaryApp = initializeApp(firebaseConfig, secondaryName);
  }

  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, internalEmail, password);
    const uid = cred.user.uid;
    await signOut(secondaryAuth).catch(() => {});
    return { uid, email: internalEmail };
  } finally {
    if (createdHere && secondaryApp) {
      await deleteApp(secondaryApp).catch(() => {});
    }
  }
}

/**
 * Allows the currently signed-in Satker account to change its own password
 * directly via Firebase Client Auth (works natively on Vercel static deploys).
 */
export async function changeCurrentSatkerPassword(
  primaryAuth: ReturnType<typeof getAuth>,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const currentUser = primaryAuth.currentUser;
  if (!currentUser || !currentUser.email || !isSatkerInternalEmail(currentUser.email)) {
    throw new Error('Perubahan kata sandi ini hanya tersedia untuk akun login Satuan Kerja.');
  }
  if (!currentPassword) {
    throw new Error('Masukkan kata sandi saat ini terlebih dahulu.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }
  if (newPassword === currentPassword) {
    throw new Error('Kata sandi baru harus berbeda dari kata sandi saat ini.');
  }

  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, newPassword);
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    if (code.includes('invalid-credential') || code.includes('wrong-password')) {
      throw new Error('Kata sandi saat ini tidak sesuai.');
    }
    if (code.includes('requires-recent-login')) {
      throw new Error('Demi keamanan, silakan keluar lalu masuk kembali sebelum mengganti kata sandi.');
    }
    throw new Error(formatSatkerAuthError(err));
  }
}

/**
 * Allows Super Admin to update a Satker account's password directly from Manajemen Pengguna
 * on Vercel or AI Studio Starter Tier (without requiring FIREBASE_SERVICE_ACCOUNT_KEY)
 * by signing into a temporary secondary FirebaseApp with the Satker's current password.
 */
export async function updateSatkerPasswordWithOldPassword(
  satkerCode: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const internalEmail = satkerCodeToInternalEmail(satkerCode);
  if (!currentPassword) {
    throw new Error('Masukkan kata sandi lama Satker terlebih dahulu.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }
  if (newPassword === currentPassword) {
    throw new Error('Kata sandi baru harus berbeda dari kata sandi lama.');
  }

  const secondaryName = 'satker-password-updater';
  let secondaryApp: FirebaseApp | undefined = getApps().find((a) => a.name === secondaryName);
  const createdHere = !secondaryApp;
  if (!secondaryApp) {
    secondaryApp = initializeApp(firebaseConfig, secondaryName);
  }

  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await signInWithEmailAndPassword(secondaryAuth, internalEmail, currentPassword);
    await updatePassword(cred.user, newPassword);
    await signOut(secondaryAuth).catch(() => {});
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    if (code.includes('invalid-credential') || code.includes('wrong-password')) {
      throw new Error('Kata sandi lama Satker tidak sesuai. Jika lupa sandi lama, gunakan tab "Reset Lupa Sandi".');
    }
    throw new Error(formatSatkerAuthError(err));
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    if (createdHere && secondaryApp) {
      await deleteApp(secondaryApp).catch(() => {});
    }
  }
}


