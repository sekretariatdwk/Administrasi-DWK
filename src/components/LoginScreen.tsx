import React, { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  ShieldCheck,
  LogIn,
  Clock,
  Ban,
  LogOut,
  BookOpen,
  Building2,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { PPDWK_SATKER_LIST } from '../data/ppdwkRegulation';
import {
  formatSatkerAuthError,
  isSatkerInternalEmail,
  signInWithSatkerAccount,
} from '../lib/satkerAuth';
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
  const [selectedSatkerCode, setSelectedSatkerCode] = useState(
    PPDWK_SATKER_LIST[0]?.code || 'PP.DWK'
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingSatker, setLoadingSatker] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSatkerSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingSatker(true);
    setErrorMsg(null);
    try {
      await signInWithSatkerAccount(auth, selectedSatkerCode, password);
    } catch (err) {
      setErrorMsg(formatSatkerAuthError(err));
    } finally {
      setLoadingSatker(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoadingGoogle(true);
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
      setLoadingGoogle(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // Pending approval or disabled account state
  if (currentUserAccount && currentUserAccount.status !== 'active') {
    const isDisabled = currentUserAccount.status === 'disabled';
    const accountLabel = isSatkerInternalEmail(currentUserAccount.email)
      ? `Akun Satker ${currentUserAccount.unitName || currentUserAccount.displayName}`
      : currentUserAccount.email;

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
                {accountLabel} · {ROLE_LABELS[currentUserAccount.role]}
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
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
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
              <p className="text-sm font-semibold text-white">Kontrol Akses Berbasis Satker</p>
              <p className="text-xs text-emerald-200/80 leading-relaxed">
                Setiap satuan kerja masuk dengan akun resminya tanpa perlu mengetik email.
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
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Akses Satuan Kerja</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Masuk ke Ruang Kerja
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Pilih Satuan Kerja Anda dan masukkan kata sandi yang diberikan Super Administrator.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 leading-relaxed">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSatkerSignIn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Pilih Satuan Kerja (Satker)
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  required
                  value={selectedSatkerCode}
                  onChange={(e) => setSelectedSatkerCode(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                >
                  {PPDWK_SATKER_LIST.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kata Sandi Satker
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi akun Satker"
                  className="w-full pl-9 pr-10 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Tampilkan atau sembunyikan kata sandi"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loadingSatker || loadingGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              {loadingSatker ? 'Memverifikasi Satker...' : 'Masuk dengan Akun Satker'}
            </button>
          </form>

          <div className="relative flex items-center gap-3 py-1">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            <span className="text-[11px] text-slate-400 uppercase tracking-wider">atau</span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
          </div>

          <button
            type="button"
            disabled={loadingGoogle || loadingSatker}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            {loadingGoogle ? 'Menghubungkan...' : 'Masuk Super Admin (Google)'}
          </button>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Belum memiliki kata sandi Satker? Hubungi <strong className="text-slate-700 dark:text-slate-300">Super Administrator</strong> untuk mengaktifkan akun login Satuan Kerja Anda melalui menu <em>Manajemen Pengguna</em>.
          </div>
        </div>
      </div>
    </div>
  );
}
