import React, { useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  Send,
  BookOpen,
  BookMarked,
  Share2,
  Hash,
  Archive,
  Tags,
  FolderTree,
  Star,
  Shield,
  Trash2,
  FileSpreadsheet,
  BarChart3,
  Download,
  Building2,
  FileType,
  FolderKanban,
  Users,
  History,
  DatabaseBackup,
  Settings,
  Search,
  Plus,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  LogOut,
  Bell,
  MessageCircle,
  KeyRound,
} from 'lucide-react';
import {
  DEFAULT_INSTITUTION_LOGO,
  DEFAULT_INSTITUTION_NAME,
  DEFAULT_INSTITUTION_SHORT,
  ROLE_LABELS,
  type NavSectionId,
  type SystemSettings,
  type UserAccount,
} from '../types/simarsip';
import { canCreateArchive } from '../lib/utils';
import { auth } from '../lib/firebase';
import { changeCurrentSatkerPassword, isSatkerInternalEmail } from '../lib/satkerAuth';
import { useToast } from './ToastContext';

interface NavGroup {
  label: string;
  items: Array<{
    id: NavSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
    superAdminOnly?: boolean;
    badgeCount?: number;
  }>;
}

interface LayoutProps {
  activeView: NavSectionId;
  onNavigate: (view: NavSectionId) => void;
  user: UserAccount;
  settings: SystemSettings | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenSearch: () => void;
  onQuickCreate: () => void;
  onLogout: () => void;
  pendingUsersCount?: number;
  pendingDispositionsCount?: number;
  children: React.ReactNode;
}

export function Layout({
  activeView,
  onNavigate,
  user,
  settings,
  darkMode,
  onToggleDarkMode,
  onOpenSearch,
  onQuickCreate,
  onLogout,
  pendingUsersCount = 0,
  pendingDispositionsCount = 0,
  children,
}: LayoutProps) {
  const { showToast } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const canChangeOwnPassword = isSatkerInternalEmail(user.email);
  const isSuperAdmin = user.role === 'super_admin';
  const isAdminOrAbove = user.role === 'super_admin' || user.role === 'admin_persuratan';

  const handleOpenPwdModal = () => {
    setOldPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setPwdError(null);
    setPwdModalOpen(true);
    setMobileOpen(false);
  };

  const handleSubmitOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd.length < 6) {
      setPwdError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setSavingPwd(true);
    try {
      await changeCurrentSatkerPassword(auth, oldPwd, newPwd);
      setPwdModalOpen(false);
      showToast('Kata sandi Satker berhasil diubah.', 'success');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Gagal mengubah kata sandi.');
    } finally {
      setSavingPwd(false);
    }
  };

  const navGroups: NavGroup[] = isSuperAdmin
    ? [
        {
          label: 'Utama',
          items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
        },
        {
          label: 'Persuratan',
          items: [
            { id: 'surat-masuk', label: 'Surat Masuk', icon: Inbox },
            { id: 'surat-keluar', label: 'Surat Keluar', icon: Send },
            {
              id: 'pengajuan-surat',
              label: 'Pengajuan & Notif WA',
              icon: MessageCircle,
              badgeCount: pendingDispositionsCount,
            },
            { id: 'register-surat', label: 'Register Surat', icon: BookOpen },
            {
              id: 'disposisi-surat',
              label: 'Disposisi Surat',
              icon: Share2,
              badgeCount: pendingDispositionsCount,
            },
            { id: 'penomoran-surat', label: 'Penomoran Surat', icon: Hash },
          ],
        },
        {
          label: 'Kearsipan',
          items: [
            { id: 'semua-arsip', label: 'Semua Arsip', icon: Archive },
            { id: 'klasifikasi-arsip', label: 'Klasifikasi Arsip', icon: Tags },
            { id: 'folder-arsip', label: 'Folder Arsip', icon: FolderTree },
            { id: 'arsip-favorit', label: 'Arsip Favorit', icon: Star },
            { id: 'arsip-permanen', label: 'Arsip Permanen', icon: Shield },
            { id: 'tempat-sampah', label: 'Tempat Sampah', icon: Trash2 },
          ],
        },
        {
          label: 'Pelaporan',
          items: [
            { id: 'rekapitulasi-surat', label: 'Rekapitulasi Surat', icon: FileSpreadsheet },
            { id: 'statistik-persuratan', label: 'Statistik Persuratan', icon: BarChart3 },
            { id: 'ekspor-data', label: 'Ekspor Data', icon: Download },
          ],
        },
        {
          label: 'Administrasi Sistem',
          items: [
            { id: 'data-lembaga-unit', label: 'Data Lembaga dan Unit', icon: Building2, adminOnly: true },
            { id: 'jenis-surat', label: 'Jenis Surat', icon: FileType, adminOnly: true },
            { id: 'kode-klasifikasi', label: 'Kode Klasifikasi', icon: FolderKanban, adminOnly: true },
            {
              id: 'manajemen-pengguna',
              label: 'Manajemen Pengguna',
              icon: Users,
              superAdminOnly: true,
              badgeCount: pendingUsersCount,
            },
            { id: 'riwayat-aktivitas', label: 'Riwayat Aktivitas', icon: History },
            { id: 'backup-restore', label: 'Backup dan Restore', icon: DatabaseBackup, adminOnly: true },
            { id: 'pedoman-sop', label: 'Pedoman & SOP', icon: BookMarked },
            { id: 'pengaturan', label: 'Pengaturan', icon: Settings, superAdminOnly: true },
          ],
        },
      ]
    : [
        {
          label: 'Utama',
          items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
        },
        {
          label: 'Layanan Surat',
          items: [
            { id: 'surat-keluar', label: 'Surat Keluar', icon: Send },
            { id: 'surat-masuk', label: 'Surat Masuk', icon: Inbox },
            {
              id: 'pengajuan-surat',
              label: 'Pengajuan & Notif WA',
              icon: MessageCircle,
              badgeCount: pendingDispositionsCount,
            },
          ],
        },
        {
          label: 'Panduan',
          items: [{ id: 'pedoman-sop', label: 'Pedoman & SOP', icon: BookMarked }],
        },
      ];

  const activeItem = navGroups.flatMap((g) => g.items).find((i) => i.id === activeView);
  const activeGroup = navGroups.find((g) => g.items.some((i) => i.id === activeView));

  const handleSelectNav = (id: NavSectionId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {!logoError ? (
            <img
              src={settings?.logoUrl || DEFAULT_INSTITUTION_LOGO}
              alt="Logo Lembaga"
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="w-8 h-8 rounded-lg object-contain shrink-0 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-bold text-sm shrink-0">
              S
            </div>
          )}
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                SIMARSIP
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {settings?.institutionShortName || DEFAULT_INSTITUTION_SHORT}
              </p>
            </div>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
            title={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
            aria-label={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Scrollable Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-5">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (item.superAdminOnly && !isSuperAdmin) return false;
            if (item.adminOnly && !isAdminOrAbove) return false;
            return true;
          });
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.label} className="space-y-1">
              {(!collapsed || isMobile) && (
                <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
                  {group.label}
                </p>
              )}
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    title={collapsed && !isMobile ? item.label : undefined}
                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </span>
                    {(!collapsed || isMobile) && item.badgeCount && item.badgeCount > 0 ? (
                      <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
                        {item.badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom user summary */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        {(!collapsed || isMobile) ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.displayName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {ROLE_LABELS[user.role]}
              </p>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {canChangeOwnPassword && (
                <button
                  type="button"
                  onClick={handleOpenPwdModal}
                  title="Ubah Sandi"
                  className="p-1.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-md transition-colors cursor-pointer"
                  aria-label="Ubah kata sandi"
                >
                  <KeyRound className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                title="Keluar"
                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md transition-colors cursor-pointer"
                aria-label="Keluar akun"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1">
            {canChangeOwnPassword && (
              <button
                type="button"
                onClick={handleOpenPwdModal}
                title="Ubah Sandi"
                className="w-full flex justify-center p-2 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-md cursor-pointer"
                aria-label="Ubah kata sandi"
              >
                <KeyRound className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Keluar"
              className="w-full flex justify-center p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
              aria-label="Keluar akun"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 no-print ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{renderSidebarContent(true)}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Single row, clean 3-zone) */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden md:inline text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                {settings?.institutionName || DEFAULT_INSTITUTION_NAME}
              </span>
              <span className="hidden md:inline text-slate-300 dark:text-slate-600">/</span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
                {activeGroup?.label || 'SIMARSIP'}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeItem?.label || 'Dashboard'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Pencarian Arsip Global (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cari Arsip</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-slate-400 dark:text-slate-500">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNav('pengajuan-surat')}
              className="relative p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title="Notifikasi & Pengajuan Surat"
              aria-label="Notifikasi pengajuan surat"
            >
              <Bell className="w-4 h-4" />
              {pendingDispositionsCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-emerald-700 text-white text-[9px] font-bold leading-[14px] text-center tabular-nums">
                  {pendingDispositionsCount > 99 ? '99+' : pendingDispositionsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title={darkMode ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
              aria-label="Ubah tema warna"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {canCreateArchive(user.role) && (
              <button
                type="button"
                onClick={onQuickCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Catat Surat / Unggah Arsip Baru (Ctrl+N)"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Catat Surat</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      {pwdModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 no-print">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Ubah Kata Sandi Satker
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPwdModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Tutup modal ubah sandi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitOwnPassword} className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Ubah kata sandi untuk akun <strong>{user.unitName || user.displayName}</strong>.
                Jika Anda lupa kata sandi lama, hubungi Super Administrator.
              </p>

              {pwdError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                  {pwdError}
                </div>
              )}

              <div>
                <label className="block font-medium mb-1">Kata Sandi Saat Ini *</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={oldPwd}
                  onChange={(e) => setOldPwd(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Kata Sandi Baru *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Minimal 6 karakter"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Konfirmasi Kata Sandi Baru *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Ulangi kata sandi baru"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwdModalOpen(false)}
                  className="px-4 py-2 font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {savingPwd ? 'Menyimpan...' : 'Simpan Sandi Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
