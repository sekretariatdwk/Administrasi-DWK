import React, { useMemo, useState } from 'react';
import { Plus, Printer, CheckCircle2, Clock, Send } from 'lucide-react';
import {
  DISPOSITION_STATUS_LABELS,
  type ArchiveRecord,
  type Disposition,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
  type UserDirectoryEntry,
} from '../../types/simarsip';
import { canManageDispositions, formatTanggalIndonesia, todayJakartaIso } from '../../lib/utils';
import { exportDispositionPdf } from '../../lib/exportUtils';
import {
  createDispositionRecord,
  updateArchiveRecord,
  updateDispositionStatus,
} from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface DispositionsViewProps {
  user: UserAccount;
  dispositions: Disposition[];
  archives: ArchiveRecord[];
  units: OrganizationalUnit[];
  userDirectory: UserDirectoryEntry[];
  settings: SystemSettings | null;
  preselectedArchive?: ArchiveRecord | null;
  onClearPreselected?: () => void;
  onOpenArchive: (archive: ArchiveRecord) => void;
  onRefresh: () => Promise<void>;
}

export function DispositionsView({
  user,
  dispositions,
  archives,
  units,
  userDirectory,
  settings,
  preselectedArchive,
  onClearPreselected,
  onOpenArchive,
  onRefresh,
}: DispositionsViewProps) {
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'all' | Disposition['status']>('all');
  const [showCreate, setShowCreate] = useState(Boolean(preselectedArchive));

  const incomingArchives = useMemo(
    () =>
      archives.filter(
        (a) => a.direction === 'incoming' && a.lifecycleStatus !== 'sampah'
      ),
    [archives]
  );

  const activeStaff = useMemo(
    () => userDirectory.filter((u) => u.status === 'active'),
    [userDirectory]
  );

  const [archiveId, setArchiveId] = useState(preselectedArchive?.id || '');
  const [toUid, setToUid] = useState('');
  const [toUnitId, setToUnitId] = useState('');
  const [instruction, setInstruction] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingDisp, setEditingDisp] = useState<Disposition | null>(null);
  const [editStatus, setEditStatus] = useState<Disposition['status']>('dalam_proses');
  const [editNotes, setEditNotes] = useState('');

  const filtered = useMemo(() => {
    return dispositions.filter((d) =>
      statusFilter === 'all' ? true : d.status === statusFilter
    );
  }, [dispositions, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetArc = incomingArchives.find((a) => a.id === (archiveId || preselectedArchive?.id));
    const targetUser = activeStaff.find((u) => u.uid === toUid) || {
      uid: user.uid,
      displayName: user.displayName,
    };
    const targetUnit = units.find((u) => u.id === toUnitId) || units[0];

    if (!targetArc || !targetUnit || !instruction.trim()) {
      showToast('Pilih surat masuk, unit tujuan, dan isi instruksi disposisi.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await createDispositionRecord(user, {
        archiveId: targetArc.id,
        letterNumber: targetArc.letterNumber,
        letterSubject: targetArc.subject,
        toUid: targetUser.uid,
        toName: targetUser.displayName,
        toUnitId: targetUnit.id,
        toUnitName: targetUnit.name,
        instruction: instruction.trim(),
        dispositionDate: todayJakartaIso(),
        dueDate: dueDate || undefined,
        status: 'menunggu',
      });

      if (targetArc.followUpStatus === 'belum') {
        await updateArchiveRecord(user, targetArc, { followUpStatus: 'proses' }).catch(() => {});
      }

      setShowCreate(false);
      onClearPreselected?.();
      setInstruction('');
      setDueDate('');
      await onRefresh();
      showToast('Disposisi surat berhasil diterbitkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat disposisi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDisp) return;
    setSubmitting(true);
    try {
      await updateDispositionStatus(user, editingDisp, editStatus, editNotes);
      if (editStatus === 'selesai') {
        const arc = archives.find((a) => a.id === editingDisp.archiveId);
        if (arc) {
          await updateArchiveRecord(user, arc, { followUpStatus: 'selesai' }).catch(() => {});
        }
      }
      setEditingDisp(null);
      await onRefresh();
      showToast('Status tindak lanjut disposisi diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui disposisi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Disposisi Surat Masuk
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Penerusan instruksi pimpinan kepada pejabat atau unit kerja beserta pelacakan penyelesaian.
          </p>
        </div>

        {canManageDispositions(user.role) && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Disposisi Baru
          </button>
        )}
      </div>

      {/* Segmented Status Filter */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {[
          { id: 'all', label: 'Semua' },
          { id: 'menunggu', label: 'Menunggu' },
          { id: 'diterima', label: 'Diterima' },
          { id: 'dalam_proses', label: 'Dalam Proses' },
          { id: 'selesai', label: 'Selesai' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              statusFilter === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-500'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Create Disposition Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Formulir Disposisi Surat Masuk</h3>
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                onClearPreselected?.();
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Pilih Surat Masuk *</label>
              <select
                required
                value={archiveId || preselectedArchive?.id || ''}
                onChange={(e) => setArchiveId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="">-- Pilih Surat Masuk --</option>
                {incomingArchives.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.letterNumber} — {a.subject}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Penerima Disposisi *</label>
              <select
                required
                value={toUid}
                onChange={(e) => {
                  setToUid(e.target.value);
                  const found = activeStaff.find((s) => s.uid === e.target.value);
                  if (found?.unitId) setToUnitId(found.unitId);
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="">-- Pilih Pejabat / Petugas --</option>
                {activeStaff.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.displayName} {s.jabatan ? `(${s.jabatan})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Unit Tujuan *</label>
              <select
                required
                value={toUnitId}
                onChange={(e) => setToUnitId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="">-- Pilih Unit Kerja --</option>
                {units.filter((u) => u.isActive).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Batas Waktu Tindak Lanjut</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Instruksi Disposisi *</label>
              <textarea
                rows={2}
                required
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="Contoh: Mohon dipelajari, hadiri rapat sesuai jadwal, dan laporkan hasilnya."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Mengirim...' : 'Kirim Disposisi'}
            </button>
          </div>
        </form>
      )}

      {/* Disposition List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-xs text-slate-500">
            Belum ada disposisi pada filter ini.
          </div>
        ) : (
          filtered.map((disp) => {
            const linkedArchive = archives.find((a) => a.id === disp.archiveId);
            return (
              <div
                key={disp.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {disp.letterNumber}
                      </span>
                      <span>·</span>
                      <span>Tanggal Disposisi: {formatTanggalIndonesia(disp.dispositionDate)}</span>
                      {disp.dueDate && (
                        <>
                          <span>·</span>
                          <span>Batas: {formatTanggalIndonesia(disp.dueDate)}</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => linkedArchive && onOpenArchive(linkedArchive)}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 text-left cursor-pointer"
                    >
                      {disp.letterSubject}
                    </button>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Dari <strong>{disp.fromName}</strong> → Kepada{' '}
                      <strong>{disp.toName}</strong> ({disp.toUnitName})
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        disp.status === 'selesai'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {disp.status === 'selesai' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {DISPOSITION_STATUS_LABELS[disp.status]}
                    </span>
                    <button
                      type="button"
                      onClick={() => exportDispositionPdf(disp, linkedArchive, settings)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Lembar Disposisi
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDisp(disp);
                        setEditStatus(disp.status);
                        setEditNotes(disp.followUpNotes || '');
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 rounded-lg cursor-pointer"
                    >
                      Tindak Lanjut
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 text-xs space-y-1">
                  <p className="text-slate-700 dark:text-slate-300">
                    <strong>Instruksi:</strong> {disp.instruction}
                  </p>
                  {disp.followUpNotes && (
                    <p className="text-slate-500 dark:text-slate-400">
                      <strong>Catatan Penyelesaian:</strong> {disp.followUpNotes}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Update Disposition Modal */}
      {editingDisp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveStatus}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold">Perbarui Tindak Lanjut Disposisi</h3>
            <div>
              <label className="block font-medium mb-1">Status Penyelesaian</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as Disposition['status'])}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {Object.entries(DISPOSITION_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Catatan Tindak Lanjut</label>
              <textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Hasil pelaksanaan atau keterangan tindak lanjut..."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDisp(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Simpan Status
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
