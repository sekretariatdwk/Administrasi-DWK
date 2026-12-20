import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Copy,
  Download,
  Edit3,
  FileText,
  History,
  Link2,
  Printer,
  QrCode,
  RefreshCw,
  Share2,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  DELIVERY_STATUS_LABELS,
  DISPOSITION_STATUS_LABELS,
  FOLLOWUP_LABELS,
  LIFECYCLE_LABELS,
  PRIORITY_LABELS,
  type ArchiveDocument,
  type ArchiveRecord,
  type AuditLogEntry,
  type Disposition,
  type DocumentVersion,
  type SystemSettings,
  type UserAccount,
} from '../../types/simarsip';
import {
  canDeleteToTrash,
  canEditArchive,
  formatBytes,
  formatTanggalIndonesia,
  formatWaktuIndonesia,
} from '../../lib/utils';
import { fetchVaultFileBlob, uploadVaultFile } from '../../lib/apiClient';
import { exportReceiptPdf } from '../../lib/exportUtils';
import {
  fetchDocumentVersions,
  replaceDocumentWithVersion,
  updateArchiveRecord,
} from '../../services/firestoreService';
import { useToast } from '../ToastContext';
import { ConfirmDialog } from '../ConfirmDialog';

interface ArchiveDetailSplitViewProps {
  archive: ArchiveRecord;
  allArchives: ArchiveRecord[];
  documents: ArchiveDocument[];
  dispositions: Disposition[];
  auditLogs: AuditLogEntry[];
  user: UserAccount;
  settings?: SystemSettings | null;
  onBack: () => void;
  onEdit: (archive: ArchiveRecord) => void;
  onOpenDisposition: (archive: ArchiveRecord) => void;
  onSelectArchive: (archive: ArchiveRecord) => void;
  onRefresh: () => Promise<void>;
}

export function ArchiveDetailSplitView({
  archive,
  allArchives,
  documents,
  dispositions,
  auditLogs,
  user,
  settings = null,
  onBack,
  onEdit,
  onOpenDisposition,
  onSelectArchive,
  onRefresh,
}: ArchiveDetailSplitViewProps) {
  const { showToast } = useToast();

  const archiveDocs = useMemo(() => {
    const list = documents.filter((d) => d.archiveId === archive.id);
    // Prioritize signed official doc ('resmi_ttd') over 'utama' over 'draf' over 'pendukung'
    const order = { resmi_ttd: 0, utama: 1, draf: 2, pendukung: 3 };
    return [...list].sort((a, b) => (order[a.docRole] ?? 9) - (order[b.docRole] ?? 9));
  }, [documents, archive.id]);

  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [leftTab, setLeftTab] = useState<'info' | 'lampiran' | 'versi' | 'riwayat'>('info');
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);

  const [replaceNote, setReplaceNote] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [relatedTargetId, setRelatedTargetId] = useState('');
  const [confirmTrash, setConfirmTrash] = useState(false);

  const activeDoc = useMemo(() => {
    if (selectedDocId) {
      const found = archiveDocs.find((d) => d.id === selectedDocId);
      if (found) return found;
    }
    return archiveDocs[0] || null;
  }, [archiveDocs, selectedDocId]);

  useEffect(() => {
    if (archiveDocs.length > 0 && !archiveDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(archiveDocs[0].id);
    }
  }, [archiveDocs, selectedDocId]);

  // Load version history
  useEffect(() => {
    fetchDocumentVersions(archive.id)
      .then(setVersions)
      .catch(() => {});
  }, [archive.id]);

  // Load authenticated blob preview when activeDoc changes
  useEffect(() => {
    let revokedUrl: string | null = null;
    if (!activeDoc) {
      setPreviewUrl(null);
      setPreviewError(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    fetchVaultFileBlob(activeDoc.fileId, activeDoc.accessKey)
      .then((blob) => {
        revokedUrl = URL.createObjectURL(blob);
        setPreviewUrl(revokedUrl);
      })
      .catch((err) => {
        setPreviewError(err instanceof Error ? err.message : 'Gagal memuat preview dokumen.');
      })
      .finally(() => setPreviewLoading(false));

    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [activeDoc?.id, activeDoc?.fileId, activeDoc?.version]);

  const handleShowQr = async () => {
    if (!qrDataUrl) {
      const targetUrl = `${window.location.origin}/?archive=${encodeURIComponent(archive.id)}`;
      const url = await QRCode.toDataURL(targetUrl, { width: 220, margin: 2 });
      setQrDataUrl(url);
    }
    setShowQr((v) => !v);
  };

  const handleCopyNumber = async () => {
    await navigator.clipboard.writeText(archive.letterNumber);
    showToast(`Nomor surat "${archive.letterNumber}" disalin.`, 'success');
  };

  const handleDownloadActive = async () => {
    if (!activeDoc) return;
    try {
      const blob = await fetchVaultFileBlob(activeDoc.fileId, activeDoc.accessKey);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeDoc.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunduh dokumen.', 'error');
    }
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeDoc) return;
    setReplacing(true);
    try {
      const uploaded = await uploadVaultFile(file);
      await replaceDocumentWithVersion({
        user,
        archive,
        existingDoc: activeDoc,
        newFile: {
          fileId: uploaded.fileId,
          accessKey: uploaded.accessKey,
          originalName: uploaded.originalName,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          sha256: uploaded.sha256,
        },
        changeNote: replaceNote || 'Pembaruan dokumen arsip',
      });
      setReplaceNote('');
      await onRefresh();
      const updatedVers = await fetchDocumentVersions(archive.id);
      setVersions(updatedVers);
      showToast('Dokumen diperbarui dan versi lama disimpan dalam riwayat.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengganti dokumen.', 'error');
    } finally {
      setReplacing(false);
    }
  };

  const handleLinkRelated = async () => {
    if (!relatedTargetId) return;
    const current = archive.relatedArchiveIds || [];
    if (current.includes(relatedTargetId)) return;
    try {
      await updateArchiveRecord(
        user,
        archive,
        { relatedArchiveIds: [...current, relatedTargetId].slice(0, 20) },
        `Menautkan surat terkait ke ${archive.letterNumber}`
      );
      setRelatedTargetId('');
      await onRefresh();
      showToast('Keterkaitan antarsurat ditambahkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menautkan surat.', 'error');
    }
  };

  const archiveDispositions = useMemo(
    () => dispositions.filter((d) => d.archiveId === archive.id),
    [dispositions, archive.id]
  );

  const archiveLogs = useMemo(
    () => auditLogs.filter((l) => l.entityId === archive.id),
    [auditLogs, archive.id]
  );

  const relatedRecords = useMemo(
    () =>
      (archive.relatedArchiveIds || [])
        .map((id) => allArchives.find((a) => a.id === id))
        .filter(Boolean) as ArchiveRecord[],
    [archive.relatedArchiveIds, allArchives]
  );

  const docRoleLabel: Record<ArchiveDocument['docRole'], string> = {
    resmi_ttd: 'Resmi Ditandatangani',
    utama: 'Dokumen Utama',
    draf: 'Draf Surat',
    pendukung: 'Lampiran Pendukung',
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali
          </button>
          <div className="min-w-0">
            <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
              {archive.archiveUid} · {archive.letterNumber}
            </p>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {archive.subject}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyNumber}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Salin Nomor
          </button>
          <button
            type="button"
            onClick={handleShowQr}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Arsip
          </button>
          <button
            type="button"
            onClick={() =>
              updateArchiveRecord(user, archive, { isFavorite: !archive.isFavorite }).then(onRefresh)
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Star
              className={`w-3.5 h-3.5 ${archive.isFavorite ? 'text-amber-500' : ''}`}
              fill={archive.isFavorite ? 'currentColor' : 'none'}
            />
            {archive.isFavorite ? 'Favorit' : 'Tandai Favorit'}
          </button>
          {archive.direction === 'incoming' && (
            <button
              type="button"
              onClick={() => onOpenDisposition(archive)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Disposisi
            </button>
          )}
          {activeDoc && (
            <button
              type="button"
              onClick={handleDownloadActive}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh
            </button>
          )}
          <button
            type="button"
            onClick={() => exportReceiptPdf(archive, settings)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title="Cetak Bukti Penerimaan Surat (Pasal 8)"
          >
            <FileText className="w-3.5 h-3.5" />
            Bukti Terima
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
          {canEditArchive(user.role, archive) && (
            <button
              type="button"
              onClick={() => onEdit(archive)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Metadata
            </button>
          )}
          {canDeleteToTrash(user.role) && archive.lifecycleStatus !== 'permanen' && archive.lifecycleStatus !== 'sampah' && (
            <button
              type="button"
              onClick={() => setConfirmTrash(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* QR Code Modal/Card */}
      {showQr && qrDataUrl && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-4">
          <img
            src={qrDataUrl}
            alt={`QR Identifikasi ${archive.archiveUid}`}
            className="w-28 h-28 rounded-lg border border-slate-200 bg-white p-1"
          />
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              QR Identifikasi Arsip Terproteksi ({archive.archiveUid})
            </p>
            <p className="text-slate-500 dark:text-slate-400 max-w-lg leading-relaxed">
              Pemindaian QR mengarahkan ke tautan arsip internal yang tetap mewajibkan autentikasi
              dan hak akses pengguna sebelum dokumen dapat dibuka.
            </p>
          </div>
        </div>
      )}

      {/* Split-Screen Desktop Grid */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* Left: Metadata, Lampiran, Versi, Riwayat */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="flex border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
            {[
              { id: 'info', label: 'Identitas & Metadata' },
              { id: 'lampiran', label: `Lampiran (${archiveDocs.length})` },
              { id: 'versi', label: `Versi (${versions.length})` },
              { id: 'riwayat', label: 'Aktivitas' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLeftTab(tab.id as typeof leftTab)}
                className={`flex-1 py-2.5 px-2 text-center border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  leftTab === tab.id
                    ? 'border-emerald-700 text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-5 space-y-5 text-xs">
            {leftTab === 'info' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-slate-400">ID Arsip Unik</p>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {archive.archiveUid}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Kategori</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {archive.direction === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Nomor Surat</p>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {archive.letterNumber}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Nomor Agenda</p>
                    <p className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                      {archive.agendaNumber}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Tanggal Surat</p>
                    <p className="font-medium mt-0.5">{formatTanggalIndonesia(archive.letterDate)}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">
                      {archive.direction === 'incoming' ? 'Tanggal Diterima' : 'Tanggal Dikirim'}
                    </p>
                    <p className="font-medium mt-0.5">
                      {formatTanggalIndonesia(archive.receivedOrSentDate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Jenis Surat</p>
                    <p className="font-medium mt-0.5">{archive.letterTypeName}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Klasifikasi</p>
                    <p className="font-medium mt-0.5">
                      {archive.classificationCode} {archive.classificationName ? `· ${archive.classificationName}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Unit Kerja</p>
                    <p className="font-medium mt-0.5">{archive.unitName}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Kerahasiaan & Prioritas</p>
                    <p className="font-medium mt-0.5">
                      {CONFIDENTIALITY_LABELS[archive.confidentiality]} · {PRIORITY_LABELS[archive.priority]}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Status Arsip & Siklus</p>
                    <p className="font-medium mt-0.5">
                      {ARCHIVE_STATUS_LABELS[archive.archiveStatus]} · {LIFECYCLE_LABELS[archive.lifecycleStatus]}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Tindak Lanjut</p>
                    <p className="font-medium mt-0.5">{FOLLOWUP_LABELS[archive.followUpStatus]}</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  {archive.direction === 'incoming' ? (
                    <div>
                      <p className="text-slate-400">Pengirim</p>
                      <p className="font-medium mt-0.5">
                        {archive.senderName || '-'} {archive.senderInstitution ? `(${archive.senderInstitution})` : ''}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="text-slate-400">Penerima / Instansi Tujuan</p>
                        <p className="font-medium mt-0.5">
                          {archive.recipientName || '-'}{' '}
                          {archive.recipientInstitution ? `(${archive.recipientInstitution})` : ''}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-400">Penandatangan & Pengiriman</p>
                        <p className="font-medium mt-0.5">
                          {archive.signerName || '-'} · {archive.deliveryMethod || '-'} ·{' '}
                          {archive.deliveryStatus ? DELIVERY_STATUS_LABELS[archive.deliveryStatus] : '-'}
                        </p>
                      </div>
                    </>
                  )}
                  <div>
                    <p className="text-slate-400">Lokasi Penyimpanan Fisik</p>
                    <p className="font-medium mt-0.5">{archive.physicalLocation || 'Belum dicatat'}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Jadwal Retensi / Catatan</p>
                    <p className="font-medium mt-0.5">
                      {archive.retentionUntil ? `Retensi hingga ${formatTanggalIndonesia(archive.retentionUntil)}` : 'Mengikuti klasifikasi'}
                    </p>
                    {archive.notes && (
                      <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {archive.notes}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-slate-400">Petugas Pencatat</p>
                    <p className="mt-0.5">
                      {archive.createdByName} · {formatWaktuIndonesia(archive.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Dispositions on this letter */}
                {archiveDispositions.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Riwayat Disposisi ({archiveDispositions.length})
                    </p>
                    {archiveDispositions.map((d) => (
                      <div key={d.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="flex justify-between font-medium">
                          <span>Kepada: {d.toName} ({d.toUnitName})</span>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {DISPOSITION_STATUS_LABELS[d.status]}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400">{d.instruction}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Related Letters */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">Surat Terkait</p>
                  {relatedRecords.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectArchive(rel)}
                      className="w-full text-left flex items-center gap-2 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="truncate font-medium">
                        {rel.letterNumber} — {rel.subject}
                      </span>
                    </button>
                  ))}
                  {canEditArchive(user.role, archive) && (
                    <div className="flex gap-2">
                      <select
                        value={relatedTargetId}
                        onChange={(e) => setRelatedTargetId(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        <option value="">Tautkan surat lain...</option>
                        {allArchives
                          .filter((a) => a.id !== archive.id && a.lifecycleStatus !== 'sampah')
                          .slice(0, 50)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.letterNumber} — {a.subject.slice(0, 45)}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!relatedTargetId}
                        onClick={handleLinkRelated}
                        className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-40 cursor-pointer"
                      >
                        Tautkan
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {leftTab === 'lampiran' && (
              <div className="space-y-3">
                {archiveDocs.length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">
                    Belum ada dokumen digital terlampir. Gunakan Edit Metadata untuk mengunggah lampiran.
                  </p>
                ) : (
                  archiveDocs.map((docItem) => (
                    <div
                      key={docItem.id}
                      onClick={() => setSelectedDocId(docItem.id)}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        activeDoc?.id === docItem.id
                          ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {docItem.originalName}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {docRoleLabel[docItem.docRole]} · v{docItem.version} · {formatBytes(docItem.sizeBytes)}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                            SHA-256: {docItem.sha256.slice(0, 20)}...
                          </p>
                        </div>
                      </div>
                    </div>
                  ))
                )}

                {activeDoc && canEditArchive(user.role, archive) && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Ganti File Aktif (Simpan Riwayat Versi)
                    </p>
                    <input
                      type="text"
                      value={replaceNote}
                      onChange={(e) => setReplaceNote(e.target.value)}
                      placeholder="Catatan perubahan versi (opsional)"
                      className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {replacing ? 'Mengunggah versi baru...' : 'Unggah File Pengganti'}
                      <input
                        type="file"
                        disabled={replacing}
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                        className="hidden"
                        onChange={handleReplaceFile}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {leftTab === 'versi' && (
              <div className="space-y-2.5">
                {versions.length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">
                    Belum ada riwayat penggantian versi dokumen.
                  </p>
                ) : (
                  versions.map((v) => (
                    <div
                      key={v.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex justify-between font-semibold">
                        <span>
                          Versi v{v.version} — {v.originalName}
                        </span>
                        <span className="font-mono text-slate-400">{formatBytes(v.sizeBytes)}</span>
                      </div>
                      <p className="text-slate-500">
                        {v.changeNote || 'Versi terdahulu'} · Oleh {v.uploadedByName} ·{' '}
                        {formatWaktuIndonesia(v.createdAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {leftTab === 'riwayat' && (
              <div className="space-y-2.5">
                {archiveLogs.length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">Belum ada log aktivitas tercatat.</p>
                ) : (
                  archiveLogs.map((log) => (
                    <div
                      key={log.id}
                      className="pb-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0 space-y-0.5"
                    >
                      <p className="font-medium text-slate-900 dark:text-slate-100">{log.summary}</p>
                      <p className="text-[11px] text-slate-500">
                        {log.actorName} · {formatWaktuIndonesia(log.createdAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Document Viewer */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[600px]">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold truncate">
                {activeDoc
                  ? `${activeDoc.originalName} (${docRoleLabel[activeDoc.docRole]} · v${activeDoc.version})`
                  : 'Preview Dokumen Digital'}
              </span>
            </div>
            {archiveDocs.length > 1 && (
              <select
                value={activeDoc?.id || ''}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="text-xs px-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                {archiveDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {docRoleLabel[d.docRole]}: {d.originalName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-3">
            {!activeDoc ? (
              <div className="text-center space-y-2 p-8">
                <FileText className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  Belum ada file dokumen yang diunggah untuk arsip ini.
                </p>
              </div>
            ) : previewLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin" />
                Memuat dokumen terenkripsi...
              </div>
            ) : previewError ? (
              <div className="text-center space-y-2 p-6 max-w-sm">
                <p className="text-xs text-red-600 dark:text-red-400">{previewError}</p>
              </div>
            ) : previewUrl && activeDoc.mimeType === 'application/pdf' ? (
              <iframe
                title={activeDoc.originalName}
                src={previewUrl}
                className="w-full h-[640px] rounded-lg bg-white border border-slate-200 dark:border-slate-800"
              />
            ) : previewUrl && activeDoc.mimeType.startsWith('image/') ? (
              <img
                src={previewUrl}
                alt={activeDoc.originalName}
                className="max-h-[640px] max-w-full object-contain rounded-lg border border-slate-200 dark:border-slate-800"
              />
            ) : (
              <div className="text-center space-y-3 p-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 max-w-md">
                <History className="w-8 h-8 text-emerald-700 mx-auto" />
                <p className="text-sm font-semibold">{activeDoc.originalName}</p>
                <p className="text-xs text-slate-500">
                  Format dokumen ({activeDoc.mimeType}) siap diunduh untuk dibuka di aplikasi pengolah
                  dokumen.
                </p>
                <button
                  type="button"
                  onClick={handleDownloadActive}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Dokumen Asli ({formatBytes(activeDoc.sizeBytes)})
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmTrash}
        danger
        title="Pindahkan ke Tempat Sampah?"
        description={`Arsip ${archive.letterNumber} akan dipindahkan ke Tempat Sampah.`}
        confirmLabel="Pindahkan"
        onCancel={() => setConfirmTrash(false)}
        onConfirm={async () => {
          await updateArchiveRecord(user, archive, {
            lifecycleStatus: 'sampah',
            deleteReason: 'Dipindahkan ke tempat sampah oleh pengguna',
          });
          setConfirmTrash(false);
          await onRefresh();
          onBack();
        }}
      />
    </div>
  );
}
