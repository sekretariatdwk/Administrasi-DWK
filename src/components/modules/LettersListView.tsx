import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Star,
  Eye,
  Edit3,
  Trash2,
  RotateCcw,
  Archive,
  CheckSquare,
  Square,
  Download,
  Share2,
} from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  FOLLOWUP_LABELS,
  LIFECYCLE_LABELS,
  PRIORITY_LABELS,
  type ArchiveDocument,
  type ArchiveRecord,
  type ClassificationCode,
  type LetterType,
  type OrganizationalUnit,
  type UserAccount,
} from '../../types/simarsip';
import {
  canCreateArchive,
  canDeleteToTrash,
  canEditArchive,
  canPermanentDelete,
  formatTanggalPendek,
} from '../../lib/utils';
import { exportArchivesToExcel } from '../../lib/exportUtils';
import { permanentDeleteArchive, updateArchiveRecord } from '../../services/firestoreService';
import { ConfirmDialog } from '../ConfirmDialog';
import { useToast } from '../ToastContext';

export type ListMode =
  | 'incoming'
  | 'outgoing'
  | 'all'
  | 'favorites'
  | 'permanent'
  | 'trash';

interface LettersListViewProps {
  mode: ListMode;
  user: UserAccount;
  archives: ArchiveRecord[];
  documents: ArchiveDocument[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  onOpenCreate: (dir: 'incoming' | 'outgoing') => void;
  onOpenDetail: (archive: ArchiveRecord) => void;
  onOpenEdit: (archive: ArchiveRecord) => void;
  onOpenDisposition: (archive: ArchiveRecord) => void;
  onRefresh: () => Promise<void>;
}

export function LettersListView({
  mode,
  user,
  archives,
  documents,
  units,
  letterTypes,
  classifications,
  onOpenCreate,
  onOpenDetail,
  onOpenEdit,
  onOpenDisposition,
  onRefresh,
}: LettersListViewProps) {
  const { showToast } = useToast();
  const [searchText, setSearchText] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkClassTarget, setBulkClassTarget] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<{
    type: 'trash' | 'purge';
    record: ArchiveRecord;
  } | null>(null);

  const docCountByArchive = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of documents) {
      map.set(d.archiveId, (map.get(d.archiveId) || 0) + 1);
    }
    return map;
  }, [documents]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return archives
      .filter((a) => {
        if (mode === 'trash') {
          if (a.lifecycleStatus !== 'sampah') return false;
        } else {
          if (a.lifecycleStatus === 'sampah') return false;
          if (mode === 'incoming' && a.direction !== 'incoming') return false;
          if (mode === 'outgoing' && a.direction !== 'outgoing') return false;
          if (mode === 'favorites' && !a.isFavorite) return false;
          if (mode === 'permanent' && a.lifecycleStatus !== 'permanen') return false;
        }

        if (unitFilter && a.unitId !== unitFilter) return false;
        if (typeFilter && a.letterTypeId !== typeFilter) return false;
        if (classFilter && a.classificationCode !== classFilter) return false;

        if (!q) return true;
        return (
          a.letterNumber.toLowerCase().includes(q) ||
          a.agendaNumber.toLowerCase().includes(q) ||
          a.archiveUid.toLowerCase().includes(q) ||
          a.subject.toLowerCase().includes(q) ||
          (a.senderInstitution || '').toLowerCase().includes(q) ||
          (a.recipientInstitution || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.letterDate.localeCompare(a.letterDate));
  }, [archives, mode, searchText, unitFilter, typeFilter, classFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((r) => r.id)));
    }
  };

  const handleToggleFavorite = async (rec: ArchiveRecord) => {
    try {
      await updateArchiveRecord(
        user,
        rec,
        { isFavorite: !rec.isFavorite },
        `${rec.isFavorite ? 'Menghapus dari' : 'Menandai'} arsip favorit: ${rec.letterNumber}`
      );
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status favorit.', 'error');
    }
  };

  const handleBulkArchive = async () => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const targets = filtered.filter((r) => selectedIds.has(r.id));
      for (const r of targets) {
        await updateArchiveRecord(
          user,
          r,
          { archiveStatus: 'diarsipkan' },
          `Pengarsipan massal: ${r.letterNumber}`
        );
      }
      setSelectedIds(new Set());
      await onRefresh();
      showToast(`${targets.length} surat berhasil ditandai Terarsip.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal pengarsipan massal.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkMoveClassification = async () => {
    if (selectedIds.size === 0 || !bulkClassTarget) return;
    const cls = classifications.find((c) => c.code === bulkClassTarget);
    if (!cls) return;
    setBulkBusy(true);
    try {
      const targets = filtered.filter((r) => selectedIds.has(r.id));
      for (const r of targets) {
        await updateArchiveRecord(
          user,
          r,
          { classificationCode: cls.code, classificationName: cls.name },
          `Pemindahan klasifikasi massal ke ${cls.code}`
        );
      }
      setSelectedIds(new Set());
      setBulkClassTarget('');
      await onRefresh();
      showToast(`${targets.length} arsip dipindahkan ke klasifikasi ${cls.code}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memindahkan klasifikasi.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleRestoreFromTrash = async (rec: ArchiveRecord) => {
    try {
      await updateArchiveRecord(
        user,
        rec,
        { lifecycleStatus: 'aktif', deleteReason: undefined },
        `Memulihkan arsip dari tempat sampah: ${rec.letterNumber}`
      );
      await onRefresh();
      showToast(`Arsip ${rec.letterNumber} berhasil dipulihkan.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan arsip.', 'error');
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    setBulkBusy(true);
    try {
      if (confirmTarget.type === 'trash') {
        await updateArchiveRecord(
          user,
          confirmTarget.record,
          {
            lifecycleStatus: 'sampah',
            deleteReason: 'Dipindahkan ke tempat sampah oleh petugas',
          },
          `Memindahkan ${confirmTarget.record.letterNumber} ke tempat sampah`
        );
        showToast('Arsip dipindahkan ke Tempat Sampah.', 'info');
      } else {
        await permanentDeleteArchive(user, confirmTarget.record);
        showToast('Arsip dihapus secara permanen.', 'success');
      }
      setConfirmTarget(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Operasi gagal.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const headingMap: Record<ListMode, { title: string; subtitle: string }> = {
    incoming: {
      title: 'Daftar Surat Masuk',
      subtitle: 'Pencatatan, disposisi, dan pengarsipan surat yang diterima lembaga.',
    },
    outgoing: {
      title: 'Daftar Surat Keluar',
      subtitle: 'Pengelolaan surat resmi lembaga beserta draf dan salinan bertanda tangan.',
    },
    all: {
      title: 'Semua Arsip Digital',
      subtitle: 'Pusat repositori arsip persuratan aktif, inaktif, dan permanen.',
    },
    favorites: {
      title: 'Arsip Favorit',
      subtitle: 'Daftar arsip penting yang ditandai untuk akses cepat.',
    },
    permanent: {
      title: 'Arsip Permanen',
      subtitle: 'Arsip vital lembaga yang dilindungi dari penghapusan dan penyusutan.',
    },
    trash: {
      title: 'Tempat Sampah',
      subtitle: 'Arsip yang dihapus sementara (soft delete) dapat dipulihkan atau dimusnahkan oleh Super Administrator.',
    },
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {headingMap[mode].title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{headingMap[mode].subtitle}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => exportArchivesToExcel(filtered, `SIMARSIP_${mode}`, 'xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor Excel
            </button>
          )}
          {canCreateArchive(user.role) && mode !== 'trash' && (
            <button
              type="button"
              onClick={() => onOpenCreate(mode === 'outgoing' ? 'outgoing' : 'incoming')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {mode === 'outgoing' ? 'Tambah Surat Keluar' : 'Tambah Surat'}
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari nomor surat, agenda, perihal, atau pengirim/tujuan..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
          />
        </div>
        <select
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Unit Kerja</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Jenis Surat</option>
          {letterTypes.map((lt) => (
            <option key={lt.id} value={lt.id}>
              {lt.name}
            </option>
          ))}
        </select>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Klasifikasi</option>
          {classifications.map((c) => (
            <option key={c.id} value={c.code}>
              {c.code} — {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Bulk Action Toolbar */}
      {selectedIds.size > 0 && canEditArchive(user.role) && mode !== 'trash' && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-emerald-900 dark:text-emerald-200">
            {selectedIds.size} item terpilih
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={handleBulkArchive}
              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              Arsipkan Massal
            </button>
            <div className="flex items-center gap-1">
              <select
                value={bulkClassTarget}
                onChange={(e) => setBulkClassTarget(e.target.value)}
                className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                <option value="">Pindah Klasifikasi...</option>
                {classifications.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
              {bulkClassTarget && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkMoveClassification}
                  className="px-3 py-1.5 font-semibold text-emerald-800 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-md cursor-pointer"
                >
                  Terapkan
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Tidak ada data surat atau arsip pada tampilan ini.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sesuaikan filter pencarian atau tambahkan pencatatan surat baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 pl-4 pr-2 w-8">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label="Pilih semua baris"
                    >
                      {selectedIds.size === filtered.length && filtered.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">No. Agenda / Surat</th>
                  <th className="py-3 px-3">Tanggal</th>
                  <th className="py-3 px-3">Perihal & Pihak Terkait</th>
                  <th className="py-3 px-3">Klasifikasi / Unit</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 pr-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((rec) => {
                  const fileCount = docCountByArchive.get(rec.id) || 0;
                  const checked = selectedIds.has(rec.id);
                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-2 align-top">
                        <button
                          type="button"
                          onClick={() => toggleSelect(rec.id)}
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Pilih baris"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-700" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {rec.letterNumber}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {rec.agendaNumber} · {rec.archiveUid}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatTanggalPendek(rec.letterDate)}
                      </td>
                      <td className="py-3 px-3 align-top max-w-sm">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(rec)}
                          className="text-left font-medium text-sm text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 line-clamp-2 cursor-pointer"
                        >
                          {rec.subject}
                        </button>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {rec.direction === 'incoming'
                            ? `Dari: ${rec.senderInstitution || rec.senderName || '-'}`
                            : `Kepada: ${rec.recipientInstitution || rec.recipientName || '-'}`}
                          {fileCount > 0 ? ` · ${fileCount} lampiran` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top">
                        <p className="text-slate-800 dark:text-slate-200 font-medium">
                          {rec.letterTypeName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {rec.classificationCode} · {rec.unitName}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <p className="text-slate-800 dark:text-slate-200 font-medium">
                          {ARCHIVE_STATUS_LABELS[rec.archiveStatus]}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {FOLLOWUP_LABELS[rec.followUpStatus]} · {PRIORITY_LABELS[rec.priority]}
                          {rec.isRestrictedConfidential
                            ? ` · ${CONFIDENTIALITY_LABELS[rec.confidentiality]}`
                            : ''}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {LIFECYCLE_LABELS[rec.lifecycleStatus]}
                        </p>
                      </td>
                      <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(rec)}
                            title="Lihat Detail & Preview Dokumen"
                            className="p-1.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 rounded cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {mode !== 'trash' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleFavorite(rec)}
                                title="Tandai Favorit"
                                className={`p-1.5 rounded cursor-pointer ${
                                  rec.isFavorite
                                    ? 'text-amber-500'
                                    : 'text-slate-400 hover:text-amber-500'
                                }`}
                              >
                                <Star className="w-4 h-4" fill={rec.isFavorite ? 'currentColor' : 'none'} />
                              </button>

                              {rec.direction === 'incoming' && (
                                <button
                                  type="button"
                                  onClick={() => onOpenDisposition(rec)}
                                  title="Buat Disposisi"
                                  className="p-1.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 rounded cursor-pointer"
                                >
                                  <Share2 className="w-4 h-4" />
                                </button>
                              )}

                              {canEditArchive(user.role, rec) && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEdit(rec)}
                                  title="Edit Metadata"
                                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}

                              {canDeleteToTrash(user.role) && rec.lifecycleStatus !== 'permanen' && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmTarget({ type: 'trash', record: rec })}
                                  title="Pindahkan ke Tempat Sampah"
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}

                          {mode === 'trash' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRestoreFromTrash(rec)}
                                title="Pulihkan Arsip"
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Pulihkan
                              </button>
                              {canPermanentDelete(user.role) && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmTarget({ type: 'purge', record: rec })}
                                  title="Hapus Permanen"
                                  className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        danger
        loading={bulkBusy}
        title={
          confirmTarget?.type === 'purge'
            ? 'Hapus Permanen Arsip?'
            : 'Pindahkan ke Tempat Sampah?'
        }
        description={
          confirmTarget?.type === 'purge'
            ? `Arsip ${confirmTarget.record.letterNumber} akan dihapus permanen dari database dan tidak dapat dikembalikan.`
            : `Arsip ${confirmTarget?.record.letterNumber} akan dipindahkan ke Tempat Sampah dan tetap dapat dipulihkan oleh administrator.`
        }
        confirmLabel={confirmTarget?.type === 'purge' ? 'Hapus Permanen' : 'Pindahkan ke Sampah'}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
