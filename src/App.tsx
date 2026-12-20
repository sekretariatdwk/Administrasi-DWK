import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  DEFAULT_INSTITUTION_LOGO,
  DEFAULT_INSTITUTION_NAME,
  type ArchiveDocument,
  type ArchiveRecord,
  type AuditLogEntry,
  type BackupHistoryEntry,
  type ClassificationCode,
  type Disposition,
  type LetterType,
  type NavSectionId,
  type NumberingFormat,
  type NumberingHistoryEntry,
  type Organization,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
  type UserDirectoryEntry,
} from './types/simarsip';
import { canCreateArchive } from './lib/utils';
import { getAiStatus, getVaultStats, type WaNotificationResponse } from './lib/apiClient';
import {
  bootstrapInitialMasterData,
  ensureUserProfile,
  fetchAllAppData,
  fetchSystemSettings,
  purgeDemoArchives,
  seedDemoSampleArchives,
} from './services/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider, useToast } from './components/ToastContext';
import { LoginScreen } from './components/LoginScreen';
import { Layout } from './components/Layout';
import { DashboardView } from './components/modules/DashboardView';
import { GlobalSearchModal } from './components/modules/GlobalSearchModal';
import { LetterFormModal } from './components/modules/LetterFormModal';
import { LettersListView } from './components/modules/LettersListView';
import { ArchiveDetailSplitView } from './components/modules/ArchiveDetailSplitView';
import { VirtualFoldersView } from './components/modules/VirtualFoldersView';
import { RegisterView } from './components/modules/RegisterView';
import { DispositionsView } from './components/modules/DispositionsView';
import { NumberingView } from './components/modules/NumberingView';
import { ClassificationAndMasterView } from './components/modules/ClassificationAndMasterView';
import { ReportsAndImportView } from './components/modules/ReportsAndImportView';
import { AdminSystemViews } from './components/modules/AdminSystemViews';
import { SopAndInventoryView } from './components/modules/SopAndInventoryView';
import { LetterSubmissionView } from './components/modules/LetterSubmissionView';
import { WaNotificationModal } from './components/WaNotificationModal';

interface AppDataset {
  settings: SystemSettings | null;
  organizations: Organization[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  numberingFormats: NumberingFormat[];
  numberingHistory: NumberingHistoryEntry[];
  userDirectory: UserDirectoryEntry[];
  archives: ArchiveRecord[];
  documents: ArchiveDocument[];
  dispositions: Disposition[];
  auditLogs: AuditLogEntry[];
  backupHistory: BackupHistoryEntry[];
  users: UserAccount[];
}

const EMPTY_DATASET: AppDataset = {
  settings: null,
  organizations: [],
  units: [],
  letterTypes: [],
  classifications: [],
  numberingFormats: [],
  numberingHistory: [],
  userDirectory: [],
  archives: [],
  documents: [],
  dispositions: [],
  auditLogs: [],
  backupHistory: [],
  users: [],
};

function SimarsipShell() {
  const { showToast } = useToast();

  // Auth & User Profile
  const [authReady, setAuthReady] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // App Data
  const [data, setData] = useState<AppDataset>(EMPTY_DATASET);
  const [loadingData, setLoadingData] = useState(false);
  const [vaultStats, setVaultStats] = useState<{
    fileCount: number;
    totalBytes: number;
    storageProvider: string;
  } | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  // Navigation & Modals
  const [activeView, setActiveView] = useState<NavSectionId>('dashboard');
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formDirection, setFormDirection] = useState<'incoming' | 'outgoing'>('incoming');
  const [editingArchive, setEditingArchive] = useState<ArchiveRecord | null>(null);
  const [dispositionTarget, setDispositionTarget] = useState<ArchiveRecord | null>(null);
  const [deepLinkChecked, setDeepLinkChecked] = useState(false);
  const [waModalState, setWaModalState] = useState<{
    result: WaNotificationResponse;
    recipientLabel: string;
    senderLabel: string;
  } | null>(null);

  // Theme preference (UI-only preference)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('simarsip_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches || false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('simarsip_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage access restriction
    }
  }, [darkMode]);

  const loadAppData = useCallback(
    async (account: UserAccount) => {
      setLoadingData(true);
      try {
        if (account.role === 'super_admin') {
          await bootstrapInitialMasterData(account).catch(() => false);
        }
        const [fetched, vStats, aiInfo] = await Promise.all([
          fetchAllAppData(account),
          getVaultStats().catch(() => null),
          getAiStatus().catch(() => ({ configured: false, model: 'gemini-4-hydrogen' })),
        ]);
        setData(fetched);
        setVaultStats(vStats);
        setAiAvailable(Boolean(aiInfo.configured));
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Gagal memuat data arsip dari server.',
          'error'
        );
      } finally {
        setLoadingData(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setAuthError(null);
      if (!fbUser) {
        setUserAccount(null);
        setData(EMPTY_DATASET);
        setSelectedArchiveId(null);
        setDeepLinkChecked(false);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await ensureUserProfile(fbUser);
        setUserAccount(profile);
        setAuthReady(true);

        if (profile.status === 'active') {
          await loadAppData(profile);
        } else {
          const publicSettings = await fetchSystemSettings().catch(() => null);
          setData((prev) => ({ ...prev, settings: publicSettings }));
        }
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Terjadi kesalahan saat memverifikasi akun.'
        );
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, [loadAppData]);

  // Read URL ?archive=<id> deep-link after authorized data loads
  useEffect(() => {
    if (deepLinkChecked || !userAccount || userAccount.status !== 'active') return;
    if (data.archives.length === 0 && loadingData) return;

    const params = new URLSearchParams(window.location.search);
    const arcId = params.get('archive');
    if (arcId) {
      const matched = data.archives.find((a) => a.id === arcId || a.archiveUid === arcId);
      if (matched) {
        setSelectedArchiveId(matched.id);
      }
    }
    setDeepLinkChecked(true);
  }, [deepLinkChecked, userAccount, data.archives, loadingData]);

  // Global Keyboard Shortcuts: Ctrl/Cmd + K (Search), Ctrl/Cmd + N (Quick Create)
  useEffect(() => {
    if (!userAccount || userAccount.status !== 'active') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (mod && e.key.toLowerCase() === 'n') {
        if (canCreateArchive(userAccount.role)) {
          e.preventDefault();
          setEditingArchive(null);
          setFormDirection(activeView === 'surat-keluar' ? 'outgoing' : 'incoming');
          setFormOpen(true);
        }
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [userAccount, activeView, searchOpen]);

  const selectedArchive = useMemo(
    () =>
      selectedArchiveId
        ? data.archives.find((a) => a.id === selectedArchiveId) || null
        : null,
    [data.archives, selectedArchiveId]
  );

  const pendingUsersCount = useMemo(
    () => data.users.filter((u) => u.status === 'pending').length,
    [data.users]
  );

  const pendingDispositionsCount = useMemo(() => {
    if (!userAccount) return 0;
    return data.dispositions.filter(
      (d) =>
        d.status !== 'selesai' &&
        (userAccount.role === 'super_admin' ||
          d.toUid === userAccount.uid ||
          (Boolean(userAccount.unitId) && d.toUnitId === userAccount.unitId))
    ).length;
  }, [data.dispositions, userAccount]);

  const handleRefresh = useCallback(async () => {
    if (!userAccount || userAccount.status !== 'active') return;
    await loadAppData(userAccount);
  }, [userAccount, loadAppData]);

  const handleNavigate = (view: NavSectionId) => {
    setSelectedArchiveId(null);
    setActiveView(view);
  };

  const handleOpenCreate = (dir: 'incoming' | 'outgoing') => {
    setEditingArchive(null);
    setFormDirection(dir);
    setFormOpen(true);
  };

  const handleOpenEdit = (archive: ArchiveRecord) => {
    setEditingArchive(archive);
    setFormDirection(archive.direction);
    setFormOpen(true);
  };

  const handleOpenDetail = (archive: ArchiveRecord) => {
    setSelectedArchiveId(archive.id);
    setSearchOpen(false);
  };

  const handleOpenDisposition = (archive: ArchiveRecord) => {
    setSelectedArchiveId(null);
    setDispositionTarget(archive);
    setActiveView(userAccount?.role === 'super_admin' ? 'disposisi-surat' : 'pengajuan-surat');
  };

  const handleSeedDemo = async () => {
    if (!userAccount) return;
    setDemoLoading(true);
    try {
      await seedDemoSampleArchives(
        userAccount,
        data.units,
        data.letterTypes,
        data.classifications
      );
      await handleRefresh();
      showToast('Data demonstrasi berhasil dimuat ke database.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data demo.', 'error');
    } finally {
      setDemoLoading(false);
    }
  };

  const handlePurgeDemo = async () => {
    if (!userAccount) return;
    const demos = data.archives.filter((a) => a.isDemoData);
    if (demos.length === 0) return;
    setDemoLoading(true);
    try {
      await purgeDemoArchives(userAccount, demos);
      await handleRefresh();
      showToast(`${demos.length} arsip demonstrasi berhasil dibersihkan.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membersihkan data demo.', 'error');
    } finally {
      setDemoLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Menghubungkan ke SIMARSIP...
          </p>
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h1 className="text-lg font-bold text-red-700 dark:text-red-400">
            Gagal Memuat Sesi Pengguna
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{authError}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
          >
            Keluar & Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  if (!userAccount || userAccount.status !== 'active') {
    return (
      <LoginScreen
        currentUserAccount={userAccount}
        institutionName={data.settings?.institutionName || DEFAULT_INSTITUTION_NAME}
        institutionLogo={data.settings?.logoUrl || DEFAULT_INSTITUTION_LOGO}
      />
    );
  }

  const renderMainContent = () => {
    if (loadingData && data.archives.length === 0 && data.units.length === 0) {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
          <div className="h-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        </div>
      );
    }

    if (selectedArchive) {
      return (
        <ArchiveDetailSplitView
          archive={selectedArchive}
          allArchives={data.archives}
          documents={data.documents}
          dispositions={data.dispositions}
          auditLogs={data.auditLogs}
          user={userAccount}
          settings={data.settings}
          onBack={() => setSelectedArchiveId(null)}
          onEdit={handleOpenEdit}
          onOpenDisposition={handleOpenDisposition}
          onSelectArchive={handleOpenDetail}
          onRefresh={handleRefresh}
        />
      );
    }

    const isSuperAdmin = userAccount.role === 'super_admin';
    const nonAdminAllowed: NavSectionId[] = [
      'dashboard',
      'surat-masuk',
      'surat-keluar',
      'pengajuan-surat',
      'pedoman-sop',
    ];
    const effectiveView: NavSectionId =
      !isSuperAdmin && !nonAdminAllowed.includes(activeView) ? 'dashboard' : activeView;

    switch (effectiveView) {
      case 'dashboard':
        return (
          <DashboardView
            user={userAccount}
            archives={data.archives}
            dispositions={data.dispositions}
            auditLogs={data.auditLogs}
            vaultStats={vaultStats}
            onNavigate={handleNavigate}
            onOpenCreate={handleOpenCreate}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenArchive={handleOpenDetail}
            onPrintRecap={() =>
              handleNavigate(isSuperAdmin ? 'rekapitulasi-surat' : 'pengajuan-surat')
            }
            onSeedDemo={handleSeedDemo}
            onPurgeDemo={handlePurgeDemo}
            demoLoading={demoLoading}
          />
        );

      case 'pengajuan-surat':
        return (
          <LetterSubmissionView
            user={userAccount}
            archives={data.archives}
            dispositions={data.dispositions}
            units={data.units}
            userDirectory={data.userDirectory}
            settings={data.settings}
            onOpenArchive={handleOpenDetail}
            onOpenCreateLetter={() => handleOpenCreate('outgoing')}
            onRefresh={handleRefresh}
          />
        );

      case 'surat-masuk':
      case 'surat-keluar':
      case 'semua-arsip':
      case 'arsip-favorit':
      case 'arsip-permanen':
      case 'tempat-sampah': {
        const modeMap: Record<
          | 'surat-masuk'
          | 'surat-keluar'
          | 'semua-arsip'
          | 'arsip-favorit'
          | 'arsip-permanen'
          | 'tempat-sampah',
          'incoming' | 'outgoing' | 'all' | 'favorites' | 'permanent' | 'trash'
        > = {
          'surat-masuk': 'incoming',
          'surat-keluar': 'outgoing',
          'semua-arsip': 'all',
          'arsip-favorit': 'favorites',
          'arsip-permanen': 'permanent',
          'tempat-sampah': 'trash',
        };
        return (
          <LettersListView
            mode={modeMap[effectiveView]}
            user={userAccount}
            archives={data.archives}
            documents={data.documents}
            units={data.units}
            letterTypes={data.letterTypes}
            classifications={data.classifications}
            onOpenCreate={handleOpenCreate}
            onOpenDetail={handleOpenDetail}
            onOpenEdit={handleOpenEdit}
            onOpenDisposition={handleOpenDisposition}
            onRefresh={handleRefresh}
          />
        );
      }

      case 'register-surat':
        return (
          <RegisterView
            user={userAccount}
            archives={data.archives}
            units={data.units}
            settings={data.settings}
            onOpenDetail={handleOpenDetail}
            onRefresh={handleRefresh}
          />
        );

      case 'disposisi-surat':
        return (
          <DispositionsView
            user={userAccount}
            dispositions={data.dispositions}
            archives={data.archives}
            units={data.units}
            userDirectory={data.userDirectory}
            settings={data.settings}
            preselectedArchive={dispositionTarget}
            onClearPreselected={() => setDispositionTarget(null)}
            onOpenArchive={handleOpenDetail}
            onRefresh={handleRefresh}
          />
        );

      case 'penomoran-surat':
        return (
          <NumberingView
            user={userAccount}
            settings={data.settings}
            organizations={data.organizations}
            units={data.units}
            letterTypes={data.letterTypes}
            classifications={data.classifications}
            formats={data.numberingFormats}
            history={data.numberingHistory}
            onRefresh={handleRefresh}
          />
        );

      case 'folder-arsip':
        return <VirtualFoldersView archives={data.archives} onOpenArchive={handleOpenDetail} />;

      case 'klasifikasi-arsip':
      case 'kode-klasifikasi':
      case 'jenis-surat':
      case 'data-lembaga-unit':
        return (
          <ClassificationAndMasterView
            mode={effectiveView}
            user={userAccount}
            archives={data.archives}
            organizations={data.organizations}
            units={data.units}
            letterTypes={data.letterTypes}
            classifications={data.classifications}
            onOpenArchive={handleOpenDetail}
            onRefresh={handleRefresh}
          />
        );

      case 'rekapitulasi-surat':
      case 'statistik-persuratan':
      case 'ekspor-data':
        return (
          <ReportsAndImportView
            mode={effectiveView}
            user={userAccount}
            archives={data.archives}
            dispositions={data.dispositions}
            units={data.units}
            letterTypes={data.letterTypes}
            settings={data.settings}
            onRefresh={handleRefresh}
          />
        );

      case 'pedoman-sop':
        return <SopAndInventoryView user={userAccount} onRefresh={handleRefresh} />;

      case 'manajemen-pengguna':
      case 'riwayat-aktivitas':
      case 'backup-restore':
      case 'pengaturan':
        return (
          <AdminSystemViews
            mode={effectiveView}
            user={userAccount}
            usersList={data.users}
            units={data.units}
            archives={data.archives}
            documents={data.documents}
            dispositions={data.dispositions}
            letterTypes={data.letterTypes}
            classifications={data.classifications}
            auditLogs={data.auditLogs}
            backupHistory={data.backupHistory}
            settings={data.settings}
            aiAvailable={aiAvailable}
            onRefresh={handleRefresh}
          />
        );
    }
  };

  return (
    <Layout
      activeView={activeView}
      onNavigate={handleNavigate}
      user={userAccount}
      settings={data.settings}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
      onOpenSearch={() => setSearchOpen(true)}
      onQuickCreate={() => handleOpenCreate(activeView === 'surat-keluar' ? 'outgoing' : 'incoming')}
      onLogout={handleLogout}
      pendingUsersCount={pendingUsersCount}
      pendingDispositionsCount={pendingDispositionsCount}
    >
      {renderMainContent()}

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        archives={data.archives}
        documents={data.documents}
        units={data.units}
        letterTypes={data.letterTypes}
        classifications={data.classifications}
        onSelectArchive={handleOpenDetail}
      />

      <LetterFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingArchive(null);
        }}
        initialDirection={formDirection}
        editingRecord={editingArchive}
        user={userAccount}
        settings={data.settings}
        organizations={data.organizations}
        units={data.units}
        letterTypes={data.letterTypes}
        classifications={data.classifications}
        numberingFormats={data.numberingFormats}
        existingArchives={data.archives}
        aiAvailable={aiAvailable}
        onSaved={async () => {
          await handleRefresh();
        }}
        onSubmittedWithWa={(payload) => {
          setWaModalState(payload);
        }}
      />

      <WaNotificationModal
        open={Boolean(waModalState)}
        onClose={() => setWaModalState(null)}
        recipientLabel={waModalState?.recipientLabel || ''}
        senderLabel={waModalState?.senderLabel || ''}
        result={waModalState?.result || null}
      />
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <SimarsipShell />
      </ToastProvider>
    </ErrorBoundary>
  );
}
