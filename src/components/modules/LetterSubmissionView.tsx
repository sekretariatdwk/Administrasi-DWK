import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  Phone,
  Plus,
  Send,
  AlertTriangle,
  FileText,
  Save,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  DISPOSITION_STATUS_LABELS,
  PRIORITY_LABELS,
  type ArchiveRecord,
  type Disposition,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
  type UserDirectoryEntry,
} from '../../types/simarsip';
import { formatTanggalIndonesia } from '../../lib/utils';
import {
  getWhatsAppStatus,
  sendWhatsAppSubmissionNotifications,
  type WaNotificationResponse,
} from '../../lib/apiClient';
import { submitLetterToSatker, updateDispositionStatus } from '../../services/firestoreService';
import { useToast } from '../ToastContext';
import { WaNotificationModal } from '../WaNotificationModal';

interface LetterSubmissionViewProps {
  user: UserAccount;
  archives: ArchiveRecord[];
  dispositions: Disposition[];
  units: OrganizationalUnit[];
  userDirectory: UserDirectoryEntry[];
  settings: SystemSettings | null;
  onOpenArchive: (archive: ArchiveRecord) => void;
  onOpenCreateLetter: () => void;
  onRefresh: () => Promise<void>;
}

function buildDirectWaUrl(phone: string | undefined, text: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('8')
    ? `62${digits}`
    : digits;
  const encoded = encodeURIComponent(text);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function LetterSubmissionView({
  user,
  archives,
  dispositions,
  units,
  userDirectory,
  settings,
  onOpenArchive,
  onOpenCreateLetter,
  onRefresh,
}: LetterSubmissionViewProps) {
  const { showToast } = useToast();

  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);
  const defaultTargetUnit = useMemo(
    () =>
      activeUnits.find((u) => u.id === 'unit_pp_dwk' || u.code.toUpperCase() === 'PP.DWK') ||
      activeUnits[0],
    [activeUnits]
  );

  const submittableArchives = useMemo(
    () => archives.filter((a) => a.lifecycleStatus !== 'sampah'),
    [archives]
  );

  // WA Gateway Status
  const [waStatus, setWaStatus] = useState<{ configured: boolean; provider: string }>({
    configured: false,
    provider: 'Link Langsung WhatsApp (wa.me)',
  });

  // Self WA Phone Editor
  const [myPhone, setMyPhone] = useState(user.phone || '');
  const [savingPhone, setSavingPhone] = useState(false);

  // Submission Form State
  const senderUnitObjDefault = useMemo(
    () => units.find((u) => u.id === user.unitId) || null,
    [units, user.unitId]
  );
  const [archiveId, setArchiveId] = useState(submittableArchives[0]?.id || '');
  const [targetUnitId, setTargetUnitId] = useState(defaultTargetUnit?.id || '');
  const [targetUserUid, setTargetUserUid] = useState('');
  const [recipientNameInput, setRecipientNameInput] = useState(
    defaultTargetUnit?.headName ||
      (defaultTargetUnit ? `Kepala ${defaultTargetUnit.name}` : '')
  );
  const [recipientPhone, setRecipientPhone] = useState(defaultTargetUnit?.whatsapp || '');
  const [senderNameInput, setSenderNameInput] = useState(
    user.displayName || senderUnitObjDefault?.headName || ''
  );
  const [senderPhone, setSenderPhone] = useState(
    user.phone || senderUnitObjDefault?.whatsapp || ''
  );
  const [saveContactToUnit, setSaveContactToUnit] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canUpdateSatkerMaster = user.role === 'super_admin' || user.role === 'admin_persuratan';

  // Tabs & Follow-up state
  const [tab, setTab] = useState<'incoming' | 'sent'>('incoming');
  const [editingDispId, setEditingDispId] = useState<string | null>(null);
  const [followUpDraft, setFollowUpDraft] = useState('');
  const [nextStatusDraft, setNextStatusDraft] = useState<Disposition['status']>('dalam_proses');
  const [savingStatus, setSavingStatus] = useState(false);

  // WA Result Modal
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waModalData, setWaModalData] = useState<{
    result: WaNotificationResponse;
    recipientLabel: string;
    senderLabel: string;
  } | null>(null);

  useEffect(() => {
    void getWhatsAppStatus().then(setWaStatus);
  }, []);

  useEffect(() => {
    setMyPhone(user.phone || '');
    setSenderPhone((prev) => prev || user.phone || senderUnitObjDefault?.whatsapp || '');
    setSenderNameInput((prev) => prev || user.displayName || senderUnitObjDefault?.headName || '');
  }, [user.phone, user.displayName, senderUnitObjDefault]);

  useEffect(() => {
    if (!archiveId && submittableArchives[0]?.id) {
      setArchiveId(submittableArchives[0].id);
    }
  }, [archiveId, submittableArchives]);

  useEffect(() => {
    if (!targetUnitId && defaultTargetUnit?.id) {
      setTargetUnitId(defaultTargetUnit.id);
      setRecipientNameInput(
        defaultTargetUnit.headName || `Kepala ${defaultTargetUnit.name}`
      );
      setRecipientPhone(defaultTargetUnit.whatsapp || '');
    }
  }, [targetUnitId, defaultTargetUnit]);

  const usersInTargetUnit = useMemo(() => {
    if (!targetUnitId) return [];
    return userDirectory.filter((u) => u.status === 'active' && u.unitId === targetUnitId);
  }, [userDirectory, targetUnitId]);

  const handleSelectTargetUnit = (nextUnitId: string) => {
    setTargetUnitId(nextUnitId);
    setTargetUserUid('');
    const unitObj = activeUnits.find((u) => u.id === nextUnitId);
    const firstActiveInUnit = userDirectory.find(
      (u) => u.status === 'active' && u.unitId === nextUnitId
    );
    setRecipientNameInput(
      unitObj?.headName ||
        firstActiveInUnit?.displayName ||
        (unitObj ? `Kepala ${unitObj.name}` : '')
    );
    setRecipientPhone(unitObj?.whatsapp || firstActiveInUnit?.phone || '');
  };

  const handleSelectTargetUser = (nextUid: string) => {
    setTargetUserUid(nextUid);
    const unitObj = activeUnits.find((u) => u.id === targetUnitId);
    const uObj = usersInTargetUnit.find((u) => u.uid === nextUid);
    if (uObj) {
      setRecipientNameInput(uObj.displayName || unitObj?.headName || '');
      setRecipientPhone(uObj.phone || unitObj?.whatsapp || '');
    } else {
      setRecipientNameInput(
        unitObj?.headName || (unitObj ? `Kepala ${unitObj.name}` : '')
      );
      setRecipientPhone(unitObj?.whatsapp || '');
    }
  };

  const handleSaveMyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPhone(true);
    try {
      const cleaned = myPhone.trim();
      await updateDoc(doc(db, 'users', user.uid), {
        phone: cleaned,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'user_directory', user.uid), {
        phone: cleaned,
        updatedAt: serverTimestamp(),
      });
      setSenderPhone(cleaned);
      await onRefresh();
      showToast('Nomor WhatsApp Anda berhasil disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan nomor WhatsApp.', 'error');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSubmitLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    const archive = submittableArchives.find((a) => a.id === archiveId);
    const targetUnit = activeUnits.find((u) => u.id === targetUnitId);
    if (!archive) {
      showToast('Pilih surat yang akan diajukan terlebih dahulu.', 'error');
      return;
    }
    if (!targetUnit) {
      showToast('Pilih Satker tujuan terlebih dahulu.', 'error');
      return;
    }
    if (!purpose.trim()) {
      showToast('Tuliskan maksud dan tujuan pengajuan surat.', 'error');
      return;
    }

    const targetUser = usersInTargetUnit.find((u) => u.uid === targetUserUid) || null;
    const senderUnitObj = units.find((u) => u.id === user.unitId);
    const senderUnitLabel = senderUnitObj
      ? `${senderUnitObj.name} (${senderUnitObj.code})`
      : user.unitName || 'Internal PP DWK';
    const recipientName =
      recipientNameInput.trim() ||
      targetUser?.displayName ||
      targetUnit.headName ||
      `Kepala ${targetUnit.name}`;
    const senderNameFinal =
      senderNameInput.trim() || user.displayName || senderUnitObj?.headName || 'Pengirim';
    const recipientUnitLabel = `${targetUnit.name} (${targetUnit.code})`;

    setSubmitting(true);
    try {
      if (canUpdateSatkerMaster && saveContactToUnit) {
        await updateDoc(doc(db, 'organizational_units', targetUnit.id), {
          headName: recipientName.slice(0, 120),
          whatsapp: recipientPhone.trim().slice(0, 40),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      await submitLetterToSatker({
        sender: user,
        archive,
        targetUnit,
        targetUser,
        purpose: purpose.trim(),
        dueDate: dueDate || undefined,
        senderName: senderNameFinal,
        recipientName,
      });

      const archiveLink = `${window.location.origin}/?archive=${encodeURIComponent(archive.id)}`;
      const waResult = await sendWhatsAppSubmissionNotifications({
        institutionName: settings?.institutionName,
        letterNumber: archive.letterNumber,
        subject: archive.subject,
        purpose: purpose.trim(),
        senderName: senderNameFinal,
        senderUnit: senderUnitLabel,
        senderPhone: senderPhone.trim(),
        recipientName,
        recipientUnit: recipientUnitLabel,
        recipientPhone: recipientPhone.trim(),
        priority: PRIORITY_LABELS[archive.priority] || 'Biasa',
        dueDate: dueDate ? formatTanggalIndonesia(dueDate) : undefined,
        archiveLink,
      });

      setWaModalData({
        result: waResult,
        recipientLabel: `${recipientName} · ${recipientUnitLabel}`,
        senderLabel: `${senderNameFinal} · ${senderUnitLabel}`,
      });
      setWaModalOpen(true);
      setPurpose('');
      setDueDate('');
      setSaveContactToUnit(false);
      setTab('sent');
      await onRefresh();
      showToast(
        waResult.configured
          ? 'Surat berhasil diajukan & notifikasi WA diproses.'
          : 'Surat berhasil diajukan! Klik link WhatsApp pada dialog untuk mengirim notif ke penerima & pengirim.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengajukan surat.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const incomingList = useMemo(
    () =>
      dispositions.filter(
        (d) =>
          user.role === 'super_admin' ||
          d.toUid === user.uid ||
          (Boolean(user.unitId) && d.toUnitId === user.unitId)
      ),
    [dispositions, user]
  );

  const sentList = useMemo(
    () => dispositions.filter((d) => user.role === 'super_admin' || d.fromUid === user.uid),
    [dispositions, user]
  );

  const activeList = tab === 'incoming' ? incomingList : sentList;
  const pendingIncomingCount = incomingList.filter((d) => d.status !== 'selesai').length;

  const handleSaveFollowUp = async (disp: Disposition) => {
    setSavingStatus(true);
    try {
      await updateDispositionStatus(user, disp, nextStatusDraft, followUpDraft);
      setEditingDispId(null);
      setFollowUpDraft('');
      await onRefresh();
      showToast('Status pengajuan surat berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status.', 'error');
    } finally {
      setSavingStatus(false);
    }
  };

  const renderQuickWaLinks = (disp: Disposition) => {
    const targetUnitObj = units.find(
      (u) => u.id === disp.toUnitId || disp.toUnitName.includes(u.code)
    );
    const senderDir = userDirectory.find((u) => u.uid === disp.fromUid);
    const archiveLink = `${window.location.origin}/?archive=${encodeURIComponent(disp.archiveId)}`;

    const msgRecipient = [
      `*NOTIFIKASI PENGAJUAN SURAT — SI ARSIP*`,
      `No. Surat: ${disp.letterNumber}`,
      `Perihal: ${disp.letterSubject}`,
      `Pengirim: ${disp.fromName}`,
      `Tujuan: ${disp.toUnitName} (${disp.toName})`,
      `Maksud & Tujuan: ${disp.instruction}`,
      `Buka: ${archiveLink}`,
    ].join('\n');

    const msgSender = [
      `*UPDATE PENGAJUAN SURAT — SI ARSIP*`,
      `No. Surat: ${disp.letterNumber}`,
      `Perihal: ${disp.letterSubject}`,
      `Tujuan: ${disp.toUnitName}`,
      `Status: ${DISPOSITION_STATUS_LABELS[disp.status]}`,
      disp.followUpNotes ? `Catatan: ${disp.followUpNotes}` : '',
      `Pantau: ${archiveLink}`,
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <div className="flex flex-wrap gap-1.5">
        <a
          href={buildDirectWaUrl(targetUnitObj?.whatsapp, msgRecipient)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded-md hover:bg-emerald-100"
        >
          <ExternalLink className="w-3 h-3" />
          WA Penerima
        </a>
        <a
          href={buildDirectWaUrl(senderDir?.phone, msgSender)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          <ExternalLink className="w-3 h-3" />
          WA Pengirim
        </a>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & WA Status */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            Pengajuan Surat & Notifikasi WhatsApp
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ajukan surat dari Satker Anda ke tujuan resmi (mis. Kepala Pesantren / PP.DWK) dengan
            notifikasi untuk pengirim maupun penerima.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateLetter}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer shrink-0 w-fit"
        >
          <Plus className="w-4 h-4" />
          Buat / Unggah Surat Baru
        </button>
      </div>

      {/* WA Status Banner */}
      <div
        className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          waStatus.configured
            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
            : 'border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {waStatus.configured ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          )}
          <p className="leading-relaxed">
            <strong>Status WhatsApp: {waStatus.provider}.</strong>{' '}
            {waStatus.configured
              ? 'Notifikasi pengajuan otomatis dikirimkan ke nomor WA penerima dan pengirim setiap kali surat diajukan.'
              : 'Saat surat diajukan, sistem menampilkan tautan WhatsApp 1-klik siap kirim untuk penerima dan pengirim. Untuk pengiriman otomatis tanpa klik, aktifkan token gateway di environment server.'}
          </p>
        </div>

        {/* Self WA Phone Form */}
        <form onSubmit={handleSaveMyPhone} className="flex items-center gap-1.5 shrink-0">
          <Phone className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
          <input
            type="text"
            value={myPhone}
            onChange={(e) => setMyPhone(e.target.value)}
            placeholder="No. WA Anda (0812...)"
            className="w-40 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={savingPhone}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 dark:bg-emerald-700 dark:hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3 h-3" />
            Simpan
          </button>
        </form>
      </div>

      {/* Submission Form */}
      <form
        onSubmit={handleSubmitLetter}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
      >
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Send className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          Form Ajukan Surat ke Satker Tujuan
        </h3>

        <div className="grid md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block font-medium mb-1">Pilih Surat yang Diajukan *</label>
            {submittableArchives.length === 0 ? (
              <div className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-between gap-3">
                <span className="text-slate-500">
                  Belum ada surat tersimpan. Buat atau unggah surat terlebih dahulu.
                </span>
                <button
                  type="button"
                  onClick={onOpenCreateLetter}
                  className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer shrink-0"
                >
                  + Buat Surat
                </button>
              </div>
            ) : (
              <select
                required
                value={archiveId}
                onChange={(e) => setArchiveId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {submittableArchives.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.letterNumber} — {a.subject}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block font-medium mb-1">Satker Tujuan *</label>
            <select
              required
              value={targetUnitId}
              onChange={(e) => handleSelectTargetUnit(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1">Pejabat Penerima (Opsional)</label>
            <select
              value={targetUserUid}
              onChange={(e) => handleSelectTargetUser(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="">Otomatis: Kepala / Admin Satker Tujuan</option>
              {usersInTargetUnit.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName} ({u.jabatan})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1">
              Nama Penerima{' '}
              <span className="text-[11px] font-normal text-slate-500">(otomatis dari Satker / manual)</span>
            </label>
            <input
              type="text"
              value={recipientNameInput}
              onChange={(e) => setRecipientNameInput(e.target.value)}
              placeholder="Contoh: K. M. Zaini Ali Wafa / Kepala Satker"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">
              Nomor WA Penerima{' '}
              <span className="text-[11px] font-normal text-slate-500">(otomatis dari Satker / manual)</span>
            </label>
            <input
              type="text"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="0812xxxxxxxx"
              className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">
              Nama Pengirim{' '}
              <span className="text-[11px] font-normal text-slate-500">(dari akun/Satker / manual)</span>
            </label>
            <input
              type="text"
              value={senderNameInput}
              onChange={(e) => setSenderNameInput(e.target.value)}
              placeholder="Nama lengkap pengirim"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">
              Nomor WA Pengirim{' '}
              <span className="text-[11px] font-normal text-slate-500">(untuk bukti notif / manual)</span>
            </label>
            <input
              type="text"
              value={senderPhone}
              onChange={(e) => setSenderPhone(e.target.value)}
              placeholder="0812xxxxxxxx"
              className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          {canUpdateSatkerMaster && (
            <label className="md:col-span-2 inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={saveContactToUnit}
                onChange={(e) => setSaveContactToUnit(e.target.checked)}
                className="accent-emerald-700"
              />
              Simpan nama & nomor WA penerima di atas sebagai data resmi Satker tujuan
            </label>
          )}

          <div className="md:col-span-2">
            <label className="block font-medium mb-1">Maksud & Tujuan Pengajuan *</label>
            <textarea
              required
              rows={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Contoh: Mohon persetujuan dan tanda tangan Kepala Pesantren untuk kegiatan..."
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Batas Waktu Tindak Lanjut (Opsional)</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="flex items-end justify-end">
            <button
              type="submit"
              disabled={submitting || submittableArchives.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Mengajukan Surat...' : 'Ajukan & Siapkan Notifikasi WA'}
            </button>
          </div>
        </div>
      </form>

      {/* Incoming / Sent Lists */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('incoming')}
              className={`px-3 py-1.5 font-semibold rounded-md cursor-pointer ${
                tab === 'incoming'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Pengajuan Masuk ({incomingList.length})
              {pendingIncomingCount > 0 ? ` · ${pendingIncomingCount} menunggu` : ''}
            </button>
            <button
              type="button"
              onClick={() => setTab('sent')}
              className={`px-3 py-1.5 font-semibold rounded-md cursor-pointer ${
                tab === 'sent'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Pengajuan Terkirim ({sentList.length})
            </button>
          </div>
        </div>

        {activeList.length === 0 ? (
          <div className="py-12 px-4 text-center text-slate-500">
            <Clock className="w-6 h-6 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
            <p>
              {tab === 'incoming'
                ? 'Belum ada pengajuan surat yang masuk untuk Satker Anda.'
                : 'Belum ada surat yang Anda ajukan.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeList.map((disp) => {
              const linkedArc = archives.find((a) => a.id === disp.archiveId);
              const isEditing = editingDispId === disp.id;
              return (
                <div key={disp.id} className="p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {disp.letterNumber}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-medium text-slate-600 dark:text-slate-300">
                          {DISPOSITION_STATUS_LABELS[disp.status]}
                        </span>
                        {disp.dueDate && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              Batas: {formatTanggalIndonesia(disp.dueDate)}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {disp.letterSubject}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        Dari: <strong>{disp.fromName}</strong> → Tujuan:{' '}
                        <strong>{disp.toUnitName}</strong> ({disp.toName})
                      </p>
                      <p className="text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 rounded-lg px-3 py-2">
                        <span className="font-semibold">Maksud & Tujuan:</span> {disp.instruction}
                      </p>
                      {disp.followUpNotes && (
                        <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                          Catatan Tindak Lanjut: {disp.followUpNotes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                      <span className="text-[11px] text-slate-400">
                        {formatTanggalIndonesia(disp.dispositionDate)}
                      </span>
                      {renderQuickWaLinks(disp)}
                      <div className="flex items-center gap-2">
                        {linkedArc && (
                          <button
                            type="button"
                            onClick={() => onOpenArchive(linkedArc)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            Lihat Surat
                          </button>
                        )}
                        {tab === 'incoming' && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDispId(isEditing ? null : disp.id);
                              setNextStatusDraft(disp.status === 'menunggu' ? 'diterima' : disp.status);
                              setFollowUpDraft(disp.followUpNotes || '');
                            }}
                            className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:underline cursor-pointer"
                          >
                            {isEditing ? 'Tutup' : 'Perbarui Status'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className="block font-medium mb-1">Status Baru</label>
                        <select
                          value={nextStatusDraft}
                          onChange={(e) => setNextStatusDraft(e.target.value as Disposition['status'])}
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="diterima">Diterima</option>
                          <option value="dalam_proses">Dalam Proses</option>
                          <option value="selesai">Selesai</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-medium mb-1">Catatan Tindak Lanjut</label>
                        <input
                          type="text"
                          value={followUpDraft}
                          onChange={(e) => setFollowUpDraft(e.target.value)}
                          placeholder="Contoh: Surat telah diterima & menunggu tanda tangan..."
                          className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingStatus}
                        onClick={() => handleSaveFollowUp(disp)}
                        className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {savingStatus ? 'Menyimpan...' : 'Simpan Status'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* WA Notification Result Modal */}
      <WaNotificationModal
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        recipientLabel={waModalData?.recipientLabel || ''}
        senderLabel={waModalData?.senderLabel || ''}
        result={waModalData?.result || null}
      />
    </div>
  );
}
