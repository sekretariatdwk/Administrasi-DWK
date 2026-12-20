import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  History,
  KeyRound,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createSatkerAuthAccount,
  formatSatkerAuthError,
  isSatkerInternalEmail,
  satkerCodeToInternalEmail,
  updateSatkerPasswordWithOldPassword,
} from '../../lib/satkerAuth';
import { db } from '../../lib/firebase';
import {
  DEFAULT_INSTITUTION_LOGO,
  DEFAULT_INSTITUTION_NAME,
  DEFAULT_INSTITUTION_SHORT,
  ROLE_LABELS,
  type ArchiveDocument,
  type ArchiveRecord,
  type AuditLogEntry,
  type BackupHistoryEntry,
  type ClassificationCode,
  type Disposition,
  type LetterType,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
  type UserRole,
  type UserStatus,
} from '../../types/simarsip';
import { formatBytes, formatWaktuIndonesia, generateDocId } from '../../lib/utils';
import {
  exportBackupZip,
  resetSatkerPasswordByAdmin,
  restoreBackupZip,
} from '../../lib/apiClient';
import {
  logAudit,
  saveArchiveDocumentMetadata,
  saveBackupHistoryRecord,
  syncOfficialPpdwkMasterData,
  updateSystemSettings,
} from '../../services/firestoreService';
import { PPDWK_OFFICIAL_IDENTITY, PPDWK_SATKER_LIST } from '../../data/ppdwkRegulation';
import { useToast } from '../ToastContext';
import { ConfirmDialog } from '../ConfirmDialog';

interface AdminSystemViewsProps {
  mode: 'manajemen-pengguna' | 'riwayat-aktivitas' | 'backup-restore' | 'pengaturan';
  user: UserAccount;
  usersList: UserAccount[];
  units: OrganizationalUnit[];
  archives: ArchiveRecord[];
  documents: ArchiveDocument[];
  dispositions: Disposition[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  auditLogs: AuditLogEntry[];
  backupHistory: BackupHistoryEntry[];
  settings: SystemSettings | null;
  aiAvailable: boolean;
  onRefresh: () => Promise<void>;
}

export function AdminSystemViews({
  mode,
  user,
  usersList,
  units,
  archives,
  documents,
  dispositions,
  letterTypes,
  classifications,
  auditLogs,
  backupHistory,
  settings,
  aiAvailable,
  onRefresh,
}: AdminSystemViewsProps) {
  const { showToast } = useToast();

  // Audit filter
  const [auditFilter, setAuditFilter] = useState('');

  // Backup / Restore state
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{
    checksum: string;
    metadata: Record<string, unknown>;
    restoredFiles: Record<string, { fileId: string; accessKey: string; sha256: string; sizeBytes: number }>;
  } | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  // Settings form state
  const [instName, setInstName] = useState(
    settings?.institutionName || DEFAULT_INSTITUTION_NAME
  );
  const [instShort, setInstShort] = useState(
    settings?.institutionShortName || DEFAULT_INSTITUTION_SHORT
  );
  const [instAddress, setInstAddress] = useState(settings?.institutionAddress || '');
  const [instPhone, setInstPhone] = useState(settings?.institutionPhone || '');
  const [instEmail, setInstEmail] = useState(settings?.institutionEmail || '');
  const [instWebsite, setInstWebsite] = useState(settings?.institutionWebsite || '');
  const [logoUrl, setLogoUrl] = useState(settings?.logoUrl || DEFAULT_INSTITUTION_LOGO);
  const [kop1, setKop1] = useState(settings?.kopHeaderLine1 || '');
  const [kop2, setKop2] = useState(settings?.kopHeaderLine2 || '');
  const [kop3, setKop3] = useState(settings?.kopHeaderLine3 || '');
  const [sigName, setSigName] = useState(settings?.defaultSignatoryName || '');
  const [sigTitle, setSigTitle] = useState(settings?.defaultSignatoryTitle || '');
  const [aiEnabled, setAiEnabled] = useState(settings?.aiEnabled ?? true);
  const [aiAllowConf, setAiAllowConf] = useState(settings?.aiAllowConfidential ?? false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [syncingRegulation, setSyncingRegulation] = useState(false);

  // Create Satker Login Account form state
  const [newSatkerUnitId, setNewSatkerUnitId] = useState(PPDWK_SATKER_LIST[0]?.id || '');
  const [newSatkerName, setNewSatkerName] = useState('');
  const [newSatkerPhone, setNewSatkerPhone] = useState('');
  const [newSatkerRole, setNewSatkerRole] = useState<UserRole>('operator');
  const [newSatkerPassword, setNewSatkerPassword] = useState('');
  const [showNewSatkerPassword, setShowNewSatkerPassword] = useState(false);
  const [creatingSatker, setCreatingSatker] = useState(false);
  const satkerFormRef = useRef<HTMLFormElement | null>(null);
  const satkerPwdInputRef = useRef<HTMLInputElement | null>(null);

  // Admin Reset Password modal state
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [resetMode, setResetMode] = useState<'with_old' | 'forgot'>('with_old');
  const [resetOldPassword, setResetOldPassword] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  // Merge all 26 official PPDWK Satker with any saved Firestore unit details (headName, whatsapp, etc.)
  const officialSatkerOptions = useMemo(() => {
    return PPDWK_SATKER_LIST.map((satker) => {
      const matched = units.find(
        (u) => u.id === satker.id || u.code.trim().toUpperCase() === satker.code.toUpperCase()
      );
      return {
        id: satker.id,
        code: satker.code,
        name: satker.name,
        level: satker.level,
        category: satker.category,
        headName: matched?.headName || '',
        whatsapp: matched?.whatsapp || '',
        isSyncedInDb: Boolean(matched),
      };
    });
  }, [units]);

  useEffect(() => {
    const valid = officialSatkerOptions.some((s) => s.id === newSatkerUnitId);
    if (!valid && officialSatkerOptions.length > 0) {
      setNewSatkerUnitId(officialSatkerOptions[0].id);
    }
  }, [newSatkerUnitId, officialSatkerOptions]);

  useEffect(() => {
    if (!settings) return;
    setInstName(settings.institutionName || DEFAULT_INSTITUTION_NAME);
    setInstShort(settings.institutionShortName || DEFAULT_INSTITUTION_SHORT);
    setInstAddress(settings.institutionAddress || '');
    setInstPhone(settings.institutionPhone || '');
    setInstEmail(settings.institutionEmail || '');
    setInstWebsite(settings.institutionWebsite || '');
    setLogoUrl(settings.logoUrl || DEFAULT_INSTITUTION_LOGO);
    setKop1(settings.kopHeaderLine1 || '');
    setKop2(settings.kopHeaderLine2 || '');
    setKop3(settings.kopHeaderLine3 || '');
    setSigName(settings.defaultSignatoryName || '');
    setSigTitle(settings.defaultSignatoryTitle || '');
    setAiEnabled(settings.aiEnabled ?? true);
    setAiAllowConf(settings.aiAllowConfidential ?? false);
  }, [settings]);

  const filteredLogs = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.actorName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q)
    );
  }, [auditLogs, auditFilter]);

  const handleUpdateUser = async (
    target: UserAccount,
    patch: {
      role?: UserRole;
      status?: UserStatus;
      unitId?: string;
      allowedUnitIds?: string[];
      phone?: string;
    }
  ) => {
    try {
      const targetUnitId = patch.unitId ?? target.unitId;
      const officialObj = officialSatkerOptions.find((u) => u.id === targetUnitId);
      const unitObj = officialObj || units.find((u) => u.id === targetUnitId);
      const nextRole = patch.role ?? target.role;
      const nextStatus = patch.status ?? target.status;
      const nextUnitId = patch.unitId !== undefined ? patch.unitId : target.unitId || '';
      const nextUnitName = unitObj?.name || target.unitName || '';
      const nextPhone = patch.phone !== undefined ? patch.phone.trim() : target.phone || '';

      await updateDoc(doc(db, 'users', target.uid), {
        role: nextRole,
        status: nextStatus,
        unitId: nextUnitId,
        unitName: nextUnitName,
        phone: nextPhone,
        allowedUnitIds: patch.allowedUnitIds ?? target.allowedUnitIds ?? (nextUnitId ? [nextUnitId] : []),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'user_directory', target.uid), {
        role: nextRole,
        status: nextStatus,
        unitId: nextUnitId,
        unitName: nextUnitName,
        phone: nextPhone,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        actor: user,
        action: 'UBAH_HAK_AKSES_PENGGUNA',
        entityType: 'users',
        entityId: target.uid,
        summary: `Memperbarui pengguna ${target.displayName}: peran ${ROLE_LABELS[nextRole]}, status ${nextStatus}${nextPhone ? `, WA ${nextPhone}` : ''}`,
      });
      await onRefresh();
      showToast(`Data ${target.displayName} diperbarui.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui pengguna.', 'error');
    }
  };

  const buildFullBackupPayload = () => {
    const filesPayload = documents.map((d) => {
      const arc = archives.find((a) => a.id === d.archiveId);
      const dirLabel = arc?.direction === 'outgoing' ? 'Surat_Keluar' : 'Surat_Masuk';
      const folderPath = `${arc?.year || 'Arsip'}/${arc?.unitName || 'Umum'}/${dirLabel}/${
        arc?.letterTypeName || 'Lainnya'
      }`;
      return {
        fileId: d.fileId,
        accessKey: d.accessKey,
        folderPath,
        originalName: d.originalName,
      };
    });

    return {
      metadata: {
        exportedAt: new Date().toISOString(),
        exportedBy: user.email,
        app: 'SIMARSIP',
        archives,
        documents,
        dispositions,
        units,
        letterTypes,
        classifications,
        settings,
      },
      files: filesPayload,
    };
  };

  const handleCreateManualBackup = async (type: 'manual' | 'pre_restore' = 'manual') => {
    setBackingUp(true);
    try {
      const payload = buildFullBackupPayload();
      const { blob, checksum, fileCount, totalFileBytes } = await exportBackupZip(payload);

      // Trigger download
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SIMARSIP_Backup_${type}_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      await saveBackupHistoryRecord(user, {
        type,
        recordCount: archives.length + dispositions.length,
        fileCount,
        totalBytes: totalFileBytes,
        checksum,
        status: 'berhasil',
        notes:
          type === 'pre_restore'
            ? 'Backup otomatis sebelum pemulihan data'
            : 'Backup lengkap metadata dan dokumen digital',
      });
      await onRefresh();
      showToast(
        `Backup berhasil (${archives.length} arsip, ${fileCount} dokumen). Checksum: ${checksum.slice(0, 12)}...`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Proses backup gagal.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleUploadBackupForValidation = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const result = await restoreBackupZip(file);
      setRestorePreview({
        checksum: result.checksum,
        metadata: result.metadata,
        restoredFiles: result.restoredFiles,
      });
      showToast('Paket backup valid dan siap dipulihkan dengan persetujuan administrator.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Paket backup tidak valid.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restorePreview || user.role !== 'super_admin') return;
    setRestoring(true);
    try {
      // 1. Pre-restore backup of current state
      await handleCreateManualBackup('pre_restore');

      const meta = restorePreview.metadata as {
        archives?: ArchiveRecord[];
        documents?: ArchiveDocument[];
      };
      const restoredArchives = Array.isArray(meta.archives) ? meta.archives : [];
      const restoredDocs = Array.isArray(meta.documents) ? meta.documents : [];

      for (const arc of restoredArchives) {
        const newId = arc.id || generateDocId('arc');
        await setDoc(doc(db, 'archives', newId), {
          ...arc,
          id: newId,
          createdByUid: user.uid,
          createdByName: user.displayName,
          updatedByUid: user.uid,
          updatedByName: user.displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const d of restoredDocs) {
        const mapped = restorePreview.restoredFiles[d.fileId];
        if (!mapped) continue;
        await saveArchiveDocumentMetadata(user, {
          archiveId: d.archiveId,
          fileId: mapped.fileId,
          accessKey: mapped.accessKey,
          originalName: d.originalName,
          mimeType: d.mimeType,
          sizeBytes: mapped.sizeBytes,
          sha256: mapped.sha256,
          docRole: d.docRole,
          version: d.version || 1,
          confidentiality: d.confidentiality,
          isRestrictedConfidential: d.isRestrictedConfidential,
          unitId: d.unitId,
        });
      }

      await logAudit({
        actor: user,
        action: 'RESTORE_BACKUP',
        entityType: 'backup_history',
        entityId: restorePreview.checksum.slice(0, 24),
        summary: `Memulihkan ${restoredArchives.length} arsip dan ${restoredDocs.length} dokumen dari backup`,
      });
      setRestorePreview(null);
      setConfirmRestore(false);
      await onRefresh();
      showToast('Pemulihan arsip dan dokumen berhasil diselesaikan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan backup.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleCreateSatkerAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUnit = officialSatkerOptions.find((u) => u.id === newSatkerUnitId);
    if (!targetUnit) {
      showToast('Pilih Satuan Kerja terlebih dahulu.', 'error');
      return;
    }
    if (!newSatkerPassword || newSatkerPassword.length < 6) {
      showToast('Kata sandi akun Satker minimal 6 karakter.', 'error');
      return;
    }
    setCreatingSatker(true);
    try {
      // Ensure official Satker document exists in Firestore organizational_units
      if (!targetUnit.isSyncedInDb) {
        const unitPayload: Record<string, unknown> = {
          id: targetUnit.id,
          orgId: 'org_utama',
          code: targetUnit.code,
          name: targetUnit.name,
          level: targetUnit.level,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (newSatkerName.trim()) unitPayload.headName = newSatkerName.trim().slice(0, 120);
        if (newSatkerPhone.trim()) unitPayload.whatsapp = newSatkerPhone.trim().slice(0, 40);
        await setDoc(doc(db, 'organizational_units', targetUnit.id), unitPayload);
      }

      const { uid, email } = await createSatkerAuthAccount(targetUnit.code, newSatkerPassword);
      const displayName =
        newSatkerName.trim() || targetUnit.headName || `Admin ${targetUnit.name}`;
      const phone = newSatkerPhone.trim() || targetUnit.whatsapp || '';

      await setDoc(doc(db, 'users', uid), {
        uid,
        email,
        displayName: displayName.slice(0, 120),
        jabatan: `Admin ${targetUnit.code}`.slice(0, 120),
        phone: phone.slice(0, 40),
        role: newSatkerRole,
        status: 'active',
        unitId: targetUnit.id,
        unitName: targetUnit.name.slice(0, 160),
        allowedUnitIds: [targetUnit.id],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'user_directory', uid), {
        uid,
        displayName: displayName.slice(0, 120),
        jabatan: `Admin ${targetUnit.code}`.slice(0, 120),
        phone: phone.slice(0, 40),
        role: newSatkerRole,
        status: 'active',
        unitId: targetUnit.id,
        unitName: targetUnit.name.slice(0, 160),
        updatedAt: serverTimestamp(),
      });

      await logAudit({
        actor: user,
        action: 'BUAT_AKUN_SATKER',
        entityType: 'users',
        entityId: uid,
        summary: `Membuat akun login Satker ${targetUnit.code} — ${targetUnit.name} (${ROLE_LABELS[newSatkerRole]})`,
      });

      setNewSatkerName('');
      setNewSatkerPhone('');
      setNewSatkerPassword('');
      await onRefresh();
      showToast(
        `Akun login Satker ${targetUnit.code} siap digunakan tanpa email!`,
        'success'
      );
    } catch (err) {
      showToast(formatSatkerAuthError(err), 'error');
    } finally {
      setCreatingSatker(false);
    }
  };

  const handleSyncOfficialSatkers = async () => {
    setSyncingRegulation(true);
    try {
      const res = await syncOfficialPpdwkMasterData(user);
      await onRefresh();
      showToast(
        `Berhasil menyinkronkan ${res.satkerCount} satker resmi, ${res.letterTypeCount} jenis surat, dan ${res.classificationCount} klasifikasi.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan data master.', 'error');
    } finally {
      setSyncingRegulation(false);
    }
  };

  const handleOpenResetModal = (target: UserAccount) => {
    setResetTarget(target);
    setResetMode('with_old');
    setResetOldPassword('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setShowResetPassword(false);
    setResetError(null);
  };

  const handleSubmitAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetMode === 'with_old' && !resetOldPassword) {
      setResetError('Masukkan kata sandi lama Satker terlebih dahulu.');
      return;
    }
    if (resetNewPassword.length < 6) {
      setResetError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setResettingPassword(true);
    try {
      if (resetMode === 'with_old') {
        const satkerCode =
          officialSatkerOptions.find((s) => s.id === resetTarget.unitId)?.code ||
          resetTarget.email.split('@')[0];
        await updateSatkerPasswordWithOldPassword(
          satkerCode,
          resetOldPassword,
          resetNewPassword
        );
        await logAudit({
          actor: user,
          action: 'UBAH_SANDI_SATKER',
          entityType: 'users',
          entityId: resetTarget.uid,
          summary: `Mengubah kata sandi akun Satker ${resetTarget.displayName}`,
        });
        setResetTarget(null);
        showToast(`Kata sandi ${resetTarget.displayName} berhasil diperbarui.`, 'success');
      } else {
        await resetSatkerPasswordByAdmin(resetTarget.uid, resetNewPassword);
        await logAudit({
          actor: user,
          action: 'RESET_SANDI_SATKER',
          entityType: 'users',
          entityId: resetTarget.uid,
          summary: `Mereset kata sandi akun Satker ${resetTarget.displayName}`,
        });
        setResetTarget(null);
        showToast(`Kata sandi ${resetTarget.displayName} berhasil direset.`, 'success');
      }
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setResettingPassword(false);
    }
  };

  const handlePickSatkerToCreate = (satkerId: string) => {
    const found = officialSatkerOptions.find((un) => un.id === satkerId);
    setNewSatkerUnitId(satkerId);
    if (found) {
      setNewSatkerName(found.headName || '');
      setNewSatkerPhone(found.whatsapp || '');
    }
    satkerFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => satkerPwdInputRef.current?.focus(), 250);
  };

  if (mode === 'manajemen-pengguna') {
    const legacyActiveCount = units.filter(
      (u) =>
        u.isActive &&
        !PPDWK_SATKER_LIST.some(
          (s) => s.id === u.id || s.code.toUpperCase() === u.code.trim().toUpperCase()
        )
    ).length;

    const satkerStatuses = officialSatkerOptions.map((satker) => {
      const expectedEmail = satkerCodeToInternalEmail(satker.code).toLowerCase();
      const matchedAccount = usersList.find(
        (u) =>
          (u.email || '').trim().toLowerCase() === expectedEmail ||
          u.unitId === satker.id ||
          (u.unitName || '').trim().toLowerCase() === satker.name.trim().toLowerCase()
      );
      return { satker, account: matchedAccount || null };
    });

    const activeAccountCount = satkerStatuses.filter((s) => s.account?.status === 'active').length;

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-700" />
              Manajemen Pengguna & Akun Satuan Kerja
            </h2>
            <p className="text-xs text-slate-500">
              Seluruh <strong>26 Satuan Kerja resmi PP DWK</strong> tersedia di sini. Satker dapat
              mengubah kata sandi sendiri melalui tombol <strong>Ubah Sandi</strong> (ikon kunci)
              di pojok kiri bawah, atau direset oleh Super Admin.
            </p>
          </div>
          <button
            type="button"
            disabled={syncingRegulation}
            onClick={handleSyncOfficialSatkers}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingRegulation ? 'animate-spin' : ''}`} />
            {syncingRegulation ? 'Menyinkronkan...' : 'Sinkronkan 26 Satker Resmi'}
          </button>
        </div>

        {legacyActiveCount > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
            <span>
              Ditemukan <strong>{legacyActiveCount}</strong> unit lama (non-resmi) yang masih aktif
              di database. Klik <strong>Sinkronkan 26 Satker Resmi</strong> untuk menonaktifkan
              unit lama tersebut.
            </span>
          </div>
        )}

        {/* Create Satker Account Card */}
        <form
          ref={satkerFormRef}
          onSubmit={handleCreateSatkerAccount}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Buat Akun Login Satuan Kerja (Tanpa Email)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Pastikan provider <strong>Email/Password</strong> sudah diaktifkan sekali di Firebase
                Console → Authentication → Sign-in method.
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label className="block font-medium mb-1">Satuan Kerja (26 Resmi) *</label>
              <select
                required
                value={newSatkerUnitId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setNewSatkerUnitId(nextId);
                  const found = officialSatkerOptions.find((un) => un.id === nextId);
                  if (found) {
                    setNewSatkerName(found.headName || '');
                    setNewSatkerPhone(found.whatsapp || '');
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {officialSatkerOptions.map((un) => (
                  <option key={un.id} value={un.id}>
                    {un.code} — {un.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium mb-1">Nama Penanggung Jawab</label>
              <input
                type="text"
                value={newSatkerName}
                onChange={(e) => setNewSatkerName(e.target.value)}
                placeholder="Otomatis dari Satker"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">No. WhatsApp</label>
              <input
                type="text"
                value={newSatkerPhone}
                onChange={(e) => setNewSatkerPhone(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Peran</label>
              <select
                value={newSatkerRole}
                onChange={(e) => setNewSatkerRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="operator">{ROLE_LABELS.operator}</option>
                <option value="pimpinan">{ROLE_LABELS.pimpinan}</option>
                <option value="admin_persuratan">{ROLE_LABELS.admin_persuratan}</option>
                <option value="viewer">{ROLE_LABELS.viewer}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-full sm:w-64">
              <label className="block font-medium mb-1">Kata Sandi Login Satker *</label>
              <div className="relative">
                <input
                  ref={satkerPwdInputRef}
                  type={showNewSatkerPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newSatkerPassword}
                  onChange={(e) => setNewSatkerPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full pl-3 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowNewSatkerPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={showNewSatkerPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                >
                  {showNewSatkerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={creatingSatker}
              className="inline-flex items-center gap-2 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {creatingSatker ? 'Membuat Akun...' : 'Buat Akun Satker'}
            </button>
          </div>
        </form>

        {/* Registered Accounts Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Daftar Akun Pengguna Terdaftar ({usersList.length})</h3>
            <span className="text-[11px] text-slate-500">
              {activeAccountCount} / {PPDWK_SATKER_LIST.length} Satker memiliki akun aktif
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-3 px-4">Nama & Identitas Akun</th>
                  <th className="py-3 px-3">Peran</th>
                  <th className="py-3 px-3">Satker / Unit Kerja</th>
                  <th className="py-3 px-3">Nomor WhatsApp</th>
                  <th className="py-3 px-3">Status Akun</th>
                  <th className="py-3 px-4 text-right">Tindakan Cepat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {usersList.map((u) => {
                  const isSatkerAcct = isSatkerInternalEmail(u.email);
                  return (
                    <tr key={u.uid}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-sm">{u.displayName}</p>
                        <p className="text-slate-500">
                          {isSatkerAcct
                            ? `Login Satker (${u.unitName || u.jabatan || 'Resmi PP DWK'})`
                            : u.email}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          disabled={u.uid === user.uid}
                          value={u.role}
                          onChange={(e) => handleUpdateUser(u, { role: e.target.value as UserRole })}
                          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {Object.entries(ROLE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={u.unitId || ''}
                          onChange={(e) =>
                            handleUpdateUser(u, {
                              unitId: e.target.value,
                              allowedUnitIds: e.target.value ? [e.target.value] : [],
                            })
                          }
                          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg max-w-[210px]"
                        >
                          <option value="">-- Pilih Satker --</option>
                          {officialSatkerOptions.map((un) => (
                            <option key={un.id} value={un.id}>
                              {un.code} — {un.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          defaultValue={u.phone || ''}
                          placeholder="0812xxxxxxxx"
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (u.phone || '')) {
                              void handleUpdateUser(u, { phone: val });
                            }
                          }}
                          className="w-36 px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </td>
                      <td className="py-3 px-3 font-medium">
                        {u.status === 'active' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                        ) : u.status === 'pending' ? (
                          <span className="text-amber-600 dark:text-amber-400">Menunggu Persetujuan</span>
                        ) : (
                          <span className="text-red-600">Dinonaktifkan</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {isSatkerAcct && (
                          <button
                            type="button"
                            onClick={() => handleOpenResetModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Reset kata sandi akun Satker ini"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Reset Sandi
                          </button>
                        )}
                        {u.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateUser(u, { status: 'active' })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Setujui
                          </button>
                        )}
                        {u.status === 'active' && u.uid !== user.uid && (
                          <button
                            type="button"
                            onClick={() => handleUpdateUser(u, { status: 'disabled' })}
                            className="px-3 py-1.5 text-red-600 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 cursor-pointer"
                          >
                            Nonaktifkan
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* All 26 Official Satker Status Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                Daftar Status Akun 26 Satuan Kerja Resmi PP DWK
              </h3>
              <p className="text-[11px] text-slate-500">
                Sesuai {PPDWK_OFFICIAL_IDENTITY.regulationTitle}. Klik{' '}
                <strong>Buat Akun</strong> untuk mengaktifkan login tanpa email bagi Satker yang
                belum punya akun.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {activeAccountCount}/{PPDWK_SATKER_LIST.length} Aktif
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5 px-4 w-10">#</th>
                  <th className="py-2.5 px-3">Kode</th>
                  <th className="py-2.5 px-3">Nama Satuan Kerja</th>
                  <th className="py-2.5 px-3">Status Akun</th>
                  <th className="py-2.5 px-3">PIC & No. WA</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {satkerStatuses.map(({ satker, account }, idx) => (
                  <tr key={satker.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {satker.code}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{satker.name}</p>
                      <p className="text-[11px] text-slate-400">{satker.category}</p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                      {account ? (
                        account.status === 'active' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                        ) : account.status === 'pending' ? (
                          <span className="text-amber-600 dark:text-amber-400">Menunggu</span>
                        ) : (
                          <span className="text-red-600">Nonaktif</span>
                        )
                      ) : (
                        <span className="text-slate-400">Belum Dibuat</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="text-slate-700 dark:text-slate-300">
                        {account?.displayName || satker.headName || '-'}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400">
                        {account?.phone || satker.whatsapp || '-'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {account && isSatkerInternalEmail(account.email) ? (
                        <button
                          type="button"
                          onClick={() => handleOpenResetModal(account)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset Sandi
                        </button>
                      ) : account ? (
                        <span className="text-[11px] text-slate-400">Akun Google</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePickSatkerToCreate(satker.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Buat Akun
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Reset Satker Password Modal */}
        {resetTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
            <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  Atur / Reset Kata Sandi Satker
                </h3>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Tutup modal reset sandi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSubmitAdminResetPassword} className="p-5 space-y-4 text-xs">
                <p className="text-slate-500 leading-relaxed">
                  Atur kata sandi untuk <strong>{resetTarget.displayName}</strong> (
                  {resetTarget.unitName || resetTarget.jabatan}).
                </p>

                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('with_old');
                      setResetError(null);
                    }}
                    className={`py-1.5 px-2 rounded-md font-semibold transition-colors cursor-pointer ${
                      resetMode === 'with_old'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Tahu Sandi Lama
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('forgot');
                      setResetError(null);
                    }}
                    className={`py-1.5 px-2 rounded-md font-semibold transition-colors cursor-pointer ${
                      resetMode === 'forgot'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    Lupa Sandi Lama
                  </button>
                </div>

                {resetMode === 'with_old' ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2 leading-relaxed">
                    Berjalan langsung di web (termasuk Vercel & Starter Tier) tanpa perlu kunci
                    Admin SDK, dan tidak mengeluarkan akun Super Admin Anda.
                  </p>
                ) : (
                  <div className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2 leading-relaxed space-y-1">
                    <p>
                      Pada proyek <strong>AI Studio Starter Tier</strong>, pembuatan kunci Admin SDK
                      dibatasi oleh Google sehingga reset tanpa sandi lama dilakukan via{' '}
                      <strong>Firebase Console → Users → ikon ⋮ → Reset password</strong> (atau
                      Upgrade ke proyek Firebase milik sendiri lalu isi{' '}
                      <code>FIREBASE_SERVICE_ACCOUNT_KEY</code> di Vercel).
                    </p>
                    <a
                      href="https://console.firebase.google.com/project/thinking-ember-m5gvv/authentication/users"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block font-semibold underline text-amber-900 dark:text-amber-100"
                    >
                      Buka Firebase Authentication Users →
                    </a>
                  </div>
                )}

                {resetError && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 leading-relaxed">
                    {resetError}
                  </div>
                )}

                {resetMode === 'with_old' && (
                  <div>
                    <label className="block font-medium mb-1">Kata Sandi Lama Satker *</label>
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      placeholder="Masukkan sandi lama Satker"
                      value={resetOldPassword}
                      onChange={(e) => setResetOldPassword(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium mb-1">Kata Sandi Baru *</label>
                  <div className="relative">
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Minimal 6 karakter"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      className="w-full pl-3 pr-9 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showResetPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">Konfirmasi Kata Sandi Baru *</label>
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Ulangi kata sandi baru"
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-4 py-2 font-medium text-slate-600 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={resettingPassword}
                    className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {resettingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'riwayat-aktivitas') {
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-700" />
              Audit Trail & Riwayat Aktivitas
            </h2>
            <p className="text-xs text-slate-500">
              Catatan jejak audit bersifat permanen dan dilindungi dari pengubahan atau penghapusan.
            </p>
          </div>
          <input
            type="text"
            value={auditFilter}
            onChange={(e) => setAuditFilter(e.target.value)}
            placeholder="Filter petugas atau aktivitas..."
            className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg w-full sm:w-64"
          />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Waktu (WIB)</th>
                  <th className="py-2.5 px-3">Pengguna</th>
                  <th className="py-2.5 px-3">Aksi</th>
                  <th className="py-2.5 px-3">Ringkasan Aktivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap text-slate-500">
                      {formatWaktuIndonesia(l.createdAt)}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold">{l.actorName}</p>
                      <p className="text-[11px] text-slate-400">{l.actorRole}</p>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      {l.action}
                    </td>
                    <td className="py-2.5 px-3">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'backup-restore') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <DatabaseBackup className="w-5 h-5 text-emerald-700" />
            Backup & Restore Data Lengkap
          </h2>
          <p className="text-xs text-slate-500">
            Backup mengemas seluruh metadata database dan file dokumen digital ke dalam paket ZIP
            berstruktur folder beserta checksum SHA-256.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">Buat Backup Lengkap (.ZIP)</h3>
            <p className="text-slate-500 leading-relaxed">
              Mencakup {archives.length} entri arsip, {documents.length} file dokumen digital dalam
              struktur folder virtual, serta konfigurasi lembaga.
            </p>
            <button
              type="button"
              disabled={backingUp}
              onClick={() => handleCreateManualBackup('manual')}
              className="inline-flex items-center gap-2 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              {backingUp ? 'Mengemas Backup...' : 'Unduh Paket Backup Lengkap'}
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">Restore dari Paket Backup</h3>
            <p className="text-slate-500 leading-relaxed">
              Sistem akan memvalidasi integritas paket dan membuat backup kondisi terkini secara
              otomatis sebelum pemulihan dijalankan.
            </p>
            {user.role === 'super_admin' ? (
              <label className="inline-flex items-center gap-2 px-4 py-2 font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg cursor-pointer">
                <Upload className="w-4 h-4" />
                {restoring ? 'Memvalidasi...' : 'Pilih File Backup (.ZIP)'}
                <input
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={handleUploadBackupForValidation}
                />
              </label>
            ) : (
              <p className="text-amber-600">Hanya Super Administrator yang berwenang melakukan restore.</p>
            )}
          </div>
        </div>

        {restorePreview && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 space-y-3 text-xs">
            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
              Paket Backup Tervalidasi (Checksum SHA-256: {restorePreview.checksum.slice(0, 20)}...)
            </p>
            <p>
              Siap memulihkan{' '}
              <strong>
                {Array.isArray(restorePreview.metadata.archives)
                  ? restorePreview.metadata.archives.length
                  : 0}
              </strong>{' '}
              arsip dan <strong>{Object.keys(restorePreview.restoredFiles).length}</strong> dokumen
              digital.
            </p>
            <button
              type="button"
              disabled={restoring}
              onClick={() => setConfirmRestore(true)}
              className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Setujui & Jalankan Restore
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Riwayat Backup</h3>
          </div>
          {backupHistory.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">Belum ada riwayat backup tercatat.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-3">Jenis</th>
                  <th className="py-2.5 px-3">Isi Paket</th>
                  <th className="py-2.5 px-3">Checksum SHA-256</th>
                  <th className="py-2.5 px-3">Petugas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {backupHistory.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 px-4 font-mono">{formatWaktuIndonesia(b.createdAt)}</td>
                    <td className="py-2.5 px-3 capitalize">{b.type.replace('_', ' ')}</td>
                    <td className="py-2.5 px-3 font-mono">
                      {b.recordCount} data · {b.fileCount} file ({formatBytes(b.totalBytes)})
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">
                      {b.checksum.slice(0, 16)}...
                    </td>
                    <td className="py-2.5 px-3">{b.createdByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <ConfirmDialog
          open={confirmRestore}
          loading={restoring}
          title="Konfirmasi Pemulihan Data (Restore)"
          description="Sistem akan membuat backup kondisi saat ini terlebih dahulu, lalu memulihkan data dan file dari paket ZIP terpilih. Lanjutkan?"
          confirmLabel="Ya, Pulihkan Data"
          onCancel={() => setConfirmRestore(false)}
          onConfirm={handleExecuteRestore}
        />
      </div>
    );
  }

  // pengaturan
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Pengaturan Identitas Lembaga & Sistem</h2>
          <p className="text-xs text-slate-500">
            Seluruh identitas lembaga, kop surat cetak, dan kebijakan fitur dapat diubah tanpa
            menyentuh source code.
          </p>
        </div>
        <button
          type="button"
          disabled={syncingRegulation}
          onClick={async () => {
            setSyncingRegulation(true);
            try {
              const res = await syncOfficialPpdwkMasterData(user);
              await onRefresh();
              showToast(
                `Berhasil menyinkronkan ${res.satkerCount} satker, ${res.letterTypeCount} jenis surat, ${res.classificationCount} klasifikasi, kop surat & nomor resmi.`,
                'success'
              );
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan data master.', 'error');
            } finally {
              setSyncingRegulation(false);
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
          title={`Terapkan ${PPDWK_OFFICIAL_IDENTITY.regulationTitle}`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingRegulation ? 'animate-spin' : ''}`} />
          {syncingRegulation ? 'Menyinkronkan...' : 'Terapkan Standar Peraturan No. 02 Th. 2025'}
        </button>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSavingSettings(true);
          try {
            await updateSystemSettings(user, {
              id: 'main',
              institutionName: instName.trim(),
              institutionShortName: instShort.trim(),
              institutionAddress: instAddress.trim(),
              institutionPhone: instPhone.trim(),
              institutionEmail: instEmail.trim(),
              institutionWebsite: instWebsite.trim(),
              logoUrl: logoUrl.trim(),
              kopHeaderLine1: kop1.trim(),
              kopHeaderLine2: kop2.trim(),
              kopHeaderLine3: kop3.trim(),
              defaultSignatoryName: sigName.trim(),
              defaultSignatoryTitle: sigTitle.trim(),
              defaultNumberingPattern: settings?.defaultNumberingPattern || '',
              aiEnabled,
              aiAllowConfidential: aiAllowConf,
              updatedByUid: user.uid,
            });
            await onRefresh();
            showToast('Pengaturan lembaga berhasil diperbarui.', 'success');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
          } finally {
            setSavingSettings(false);
          }
        }}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 text-xs"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium mb-1">Nama Resmi Lembaga / Pesantren *</label>
            <input
              type="text"
              required
              value={instName}
              onChange={(e) => setInstName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Singkatan Lembaga *</label>
            <input
              type="text"
              required
              value={instShort}
              onChange={(e) => setInstShort(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Alamat Sekretariat</label>
            <input
              type="text"
              value={instAddress}
              onChange={(e) => setInstAddress(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">URL Logo Lembaga</label>
            <input
              type="text"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Telepon</label>
            <input
              type="text"
              value={instPhone}
              onChange={(e) => setInstPhone(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Email Resmi</label>
            <input
              type="email"
              value={instEmail}
              onChange={(e) => setInstEmail(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Kop Surat Baris 1 (Judul Yayasan)</label>
            <input
              type="text"
              value={kop1}
              onChange={(e) => setKop1(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Kop Surat Baris 2 (Unit / Sekretariat)</label>
            <input
              type="text"
              value={kop2}
              onChange={(e) => setKop2(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium mb-1">Kop Surat Baris 3 (Alamat & Kontak)</label>
            <input
              type="text"
              value={kop3}
              onChange={(e) => setKop3(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Pejabat Penandatangan Default</label>
            <input
              type="text"
              value={sigName}
              onChange={(e) => setSigName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Jabatan Penandatangan Default</label>
            <input
              type="text"
              value={sigTitle}
              onChange={(e) => setSigTitle(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>

        {/* AI & Security Policy */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-700" />
            Integrasi Gemini AI & Keamanan Layanan Eksternal
          </h3>
          <p className="text-slate-500">
            Status Kunci API Server:{' '}
            <strong>{aiAvailable ? 'Terkonfigurasi' : 'Belum Diatur (Settings > Secrets)'}</strong>.
            Aplikasi tetap berjalan penuh walaupun fitur AI dinonaktifkan.
          </p>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
            />
            <span>Aktifkan bantuan ekstraksi metadata & OCR surat menggunakan Gemini AI</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={aiAllowConf}
              onChange={(e) => setAiAllowConf(e.target.checked)}
            />
            <span className="flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-amber-600" />
              Izinkan pemrosesan AI untuk surat berkategori Rahasia (tidak disarankan secara default)
            </span>
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 px-5 py-2.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>
    </div>
  );
}
