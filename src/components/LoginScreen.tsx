import React, { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { ShieldCheck, LogIn, Clock, Ban, LogOut, BookOpen } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  DEFAULT_INSTITUTION_LOGO,
  DEFAULT_INSTITUTION_NAME,
  ROLE_LABELS,
  type UserAccount,
} from '../types/simarsip';

interface LoginScreenProps {
  currentUserAccount?: UserAccount | null;
  institutionName?: string;
  institutionLogo?: string;
}

export function LoginScreen({
  currentUserAccount,
  institutionName = DEFAULT_INSTITUTION_NAME,
  institutionLogo = DEFAULT_INSTITUTION_LOGO,
}: LoginScreenProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';
        setErrorMsg(
          `Domain "${host}" belum diizinkan di Firebase Authentication. Buka Firebase Console > Authentication > Settings > Authorized domains, lalu tambahkan "${host}".`
        );
      } else if (!msg.includes('popup-closed-by-user')) {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // Pending approval or disabled account state
  if (currentUserAccount && currentUserAccount.status !== 'active') {
    const isDisabled = currentUserAccount.status === 'disabled';
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="flex items-center gap-4">
            <div
              className={`p-3 rounded-xl ${
                isDisabled
                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
              }`}
            >
              {isDisabled ? <Ban className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {isDisabled ? 'Akun Dinonaktifkan' : 'Menunggu Persetujuan Administrator'}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {currentUserAccount.email} · {ROLE_LABELS[currentUserAccount.role]}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isDisabled
              ? 'Akses akun Anda ke sistem persuratan saat ini dinonaktifkan oleh Super Administrator. Hubungi sekretariat lembaga apabila ini merupakan kekeliruan.'
              : 'Pendaftaran akun Anda berhasil dicatat. Demi keamanan arsip lembaga, akun baru memerlukan persetujuan dan penetapan unit kerja oleh Super Administrator sebelum dapat mengakses dokumen persuratan.'}
          </p>

          <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              ID: {currentUserAccount.uid.slice(0, 12)}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Keluar Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Left Institutional Panel */}
      <div className="lg:col-span-7 bg-emerald-950 text-white p-8 lg:p-16 flex flex-col justify-between">
        <div className="flex items-center gap-3">
          {!imgFailed ? (
            <img
              src={institutionLogo}
              alt="Logo Lembaga SIMARSIP"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-[52px] h-[52px] rounded-lg object-contain bg-[#443030] p-0.5"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-emerald-800 flex items-center justify-center">
              <BookOpen className="w-6 h-6 text-emerald-100" />
            </div>
          )}
          <div>
            <p className="text-base font-bold tracking-tight">SI ARSIP</p>
            <p className="text-xs text-emerald-200/85">{institutionName}</p>
          </div>
        </div>

        <div className="my-12 max-w-xl space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">
              {institutionName}
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-balance">
              Tata Kelola Persuratan & Arsip Lembaga yang Terpusat, Aman, dan Akuntabel.
            </h1>
          </div>
          <p className="text-base text-emerald-100/85 leading-relaxed">
            Sistem Informasi Manajemen Persuratan dan Arsip Digital resmi untuk mendukung tertib
            administrasi {institutionName} dan menjaga kesinambungan arsip lintas periode kepengurusan.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-emerald-800/70">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Penomoran & Disposisi Terstruktur</p>
              <p className="text-xs text-emerald-200/80 leading-relaxed">
                Penomoran otomatis bebas benturan dan lembar disposisi siap cetak.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Kontrol Akses Berbasis Peran</p>
              <p className="text-xs text-emerald-200/80 leading-relaxed">
                Perlindungan dokumen rahasia, riwayat versi, dan jejak audit permanen.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-emerald-200/70">
          {institutionName} · Zona Waktu Standar WIB (Asia/Jakarta)
        </p>
      </div>

      {/* Right Sign-in Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-8 lg:p-14">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Akses Terautentikasi</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Masuk ke Ruang Kerja
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Gunakan akun Google resmi yang terdaftar atau disetujui oleh administrator lembaga Anda.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'Menghubungkan...' : 'Masuk dengan Akun Google'}
          </button>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <p>
              Pengguna baru akan berstatus <strong className="text-slate-700 dark:text-slate-300">Menunggu Persetujuan</strong> hingga
              Super Administrator menetapkan peran dan unit kerjanya.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
