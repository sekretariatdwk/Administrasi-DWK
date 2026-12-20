import React, { useMemo, useState } from 'react';
import { Hash, Plus, Ban, Save } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import type {
  ClassificationCode,
  LetterType,
  NumberingFormat,
  NumberingHistoryEntry,
  Organization,
  OrganizationalUnit,
  SystemSettings,
  UserAccount,
} from '../../types/simarsip';
import {
  canManageMasterData,
  canManageNumbering,
  compileLetterNumberPattern,
  formatWaktuIndonesia,
  generateDocId,
} from '../../lib/utils';
import { cancelLetterNumber, issueAutomaticLetterNumber, logAudit } from '../../services/firestoreService';
import {
  PPDWK_OBJECT_CODES,
  PPDWK_OFFICIAL_IDENTITY,
  PPDWK_PERIHAL_CODES,
} from '../../data/ppdwkRegulation';
import { useToast } from '../ToastContext';

interface NumberingViewProps {
  user: UserAccount;
  settings: SystemSettings | null;
  organizations: Organization[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  formats: NumberingFormat[];
  history: NumberingHistoryEntry[];
  onRefresh: () => Promise<void>;
}

export function NumberingView({
  user,
  settings,
  organizations,
  units,
  letterTypes,
  classifications,
  formats,
  history,
  onRefresh,
}: NumberingViewProps) {
  const { showToast } = useToast();
  const activeFormat = formats.find((f) => f.isDefault) || formats[0];

  const [pattern, setPattern] = useState(
    activeFormat?.pattern || PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern
  );
  const [orgCode, setOrgCode] = useState(
    activeFormat?.orgCode || organizations[0]?.code || 'PP.DWK'
  );
  const [resetPolicy, setResetPolicy] = useState<NumberingFormat['resetPolicy']>(
    activeFormat?.resetPolicy || 'per_tahun'
  );
  const [padDigits, setPadDigits] = useState(activeFormat?.padDigits || 3);
  const [savingFmt, setSavingFmt] = useState(false);

  const [selUnitId, setSelUnitId] = useState(units[0]?.id || '');
  const [customIssuer, setCustomIssuer] = useState('');
  const [objectCode, setObjectCode] = useState<'A' | 'B'>('A');
  const [perihalCode, setPerihalCode] = useState<'01' | '02' | '03'>('03');
  const [selTypeId, setSelTypeId] = useState(letterTypes[0]?.id || '');
  const [selClassCode, setSelClassCode] = useState(classifications[0]?.code || 'A-01');
  const [subject, setSubject] = useState('');
  const [issuing, setIssuing] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<NumberingHistoryEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const now = new Date();
  const effectiveIssuerCode = useMemo(() => {
    if (customIssuer.trim()) return customIssuer.trim();
    const unit = units.find((u) => u.id === selUnitId);
    return unit?.code || 'PP.DWK';
  }, [customIssuer, units, selUnitId]);

  const previewNumber = useMemo(() => {
    const lType = letterTypes.find((t) => t.id === selTypeId);
    return compileLetterNumberPattern(pattern, {
      seq: 1,
      padDigits,
      orgCode,
      unitCode: effectiveIssuerCode,
      typeCode: lType?.code || 'UND',
      classCode: selClassCode,
      objectCode,
      perihalCode,
      month: now.getMonth() + 1,
      year: now.getFullYear(),
    });
  }, [pattern, padDigits, orgCode, effectiveIssuerCode, selTypeId, selClassCode, objectCode, perihalCode, letterTypes]);

  const handleSaveFormat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMasterData(user.role)) return;
    setSavingFmt(true);
    try {
      const id = activeFormat?.id || 'fmt_standar';
      await setDoc(doc(db, 'numbering_formats', id), {
        id,
        name: activeFormat?.name || 'Format Standar Lembaga',
        pattern: pattern.trim(),
        orgCode: orgCode.trim(),
        resetPolicy,
        padDigits: Number(padDigits) || 3,
        isDefault: true,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        actor: user,
        action: 'UBAH_FORMAT_NOMOR',
        entityType: 'numbering_formats',
        entityId: id,
        summary: `Mengubah template penomoran surat menjadi ${pattern}`,
      });
      await onRefresh();
      showToast('Konfigurasi format penomoran surat disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan format.', 'error');
    } finally {
      setSavingFmt(false);
    }
  };

  const handleIssue = async (status: 'terbit' | 'reservasi') => {
    if (!activeFormat && !pattern) return;
    const unit = units.find((u) => u.id === selUnitId);
    const lType = letterTypes.find((t) => t.id === selTypeId);
    setIssuing(true);
    try {
      const fmt: NumberingFormat = activeFormat || {
        id: 'fmt_standar',
        name: 'Format Standar',
        pattern,
        orgCode,
        resetPolicy,
        padDigits,
        isDefault: true,
        isActive: true,
      };
      const entry = await issueAutomaticLetterNumber({
        user,
        format: { ...fmt, pattern, orgCode, resetPolicy, padDigits },
        orgCode,
        unitCode: effectiveIssuerCode,
        unitId: unit?.id,
        typeCode: lType?.code || 'SRT',
        classCode: selClassCode,
        objectCode,
        perihalCode,
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        status,
        subject: subject.trim() || (status === 'reservasi' ? 'Reservasi Nomor Surat' : 'Surat Resmi'),
      });
      setSubject('');
      await onRefresh();
      showToast(
        `${status === 'reservasi' ? 'Reservasi' : 'Penerbitan'} nomor ${entry.letterNumber} berhasil.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menerbitkan nomor.', 'error');
    } finally {
      setIssuing(false);
    }
  };

  const handleCancelNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    try {
      await cancelLetterNumber(user, cancelTarget, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason('');
      await onRefresh();
      showToast('Nomor surat dibatalkan dan dicatat agar tidak dipakai ulang.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membatalkan nomor.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Sistem Penomoran Surat Otomatis
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Transaksi atomik mencegah benturan nomor saat digunakan bersamaan. Nomor yang terbit atau
          dibatalkan tidak digunakan ulang secara otomatis.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-4">
        {/* Format Configurator */}
        <form
          onSubmit={handleSaveFormat}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Konfigurasi Format Nomor Surat</h3>
            <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
              Contoh: {previewNumber}
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block font-medium mb-1">Pola Format</label>
              <input
                type="text"
                disabled={!canManageMasterData(user.role)}
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Token tersedia: {'{NO}'}, {'{UNIT}'}/{'{PENGELUAR}'}, {'{OBJEK}'}, {'{PERIHAL}'},{' '}
                {'{LEMBAGA}'}, {'{JENIS}'}, {'{KLASIFIKASI}'}, {'{ROMAWI}'}, {'{BULAN}'}, {'{TAHUN}'}
              </p>
              {canManageMasterData(user.role) && (
                <button
                  type="button"
                  onClick={() => {
                    setPattern(PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern);
                    setOrgCode('PP.DWK');
                    setPadDigits(3);
                    setResetPolicy('per_tahun');
                  }}
                  className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Terapkan Format Resmi Peraturan No. 02 Th. 2025 ({PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern})
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-medium mb-1">Kode Lembaga</label>
                <input
                  type="text"
                  disabled={!canManageMasterData(user.role)}
                  value={orgCode}
                  onChange={(e) => setOrgCode(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Digit Urut</label>
                <input
                  type="number"
                  min={2}
                  max={6}
                  disabled={!canManageMasterData(user.role)}
                  value={padDigits}
                  onChange={(e) => setPadDigits(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Reset Nomor</label>
                <select
                  disabled={!canManageMasterData(user.role)}
                  value={resetPolicy}
                  onChange={(e) => setResetPolicy(e.target.value as NumberingFormat['resetPolicy'])}
                  className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="per_tahun">Per Tahun</option>
                  <option value="per_kategori">Per Kategori</option>
                  <option value="berkelanjutan">Berkelanjutan</option>
                </select>
              </div>
            </div>
          </div>

          {canManageMasterData(user.role) && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingFmt}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {savingFmt ? 'Menyimpan...' : 'Simpan Format'}
              </button>
            </div>
          )}
        </form>

        {/* Issue / Reserve Number */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <h3 className="text-sm font-semibold">Terbitkan atau Reservasi Nomor Baru</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Satker Pengeluar</label>
              <select
                value={selUnitId}
                onChange={(e) => setSelUnitId(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {units.filter((u) => u.isActive).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Kode Kepanitiaan (opsional)</label>
              <input
                type="text"
                value={customIssuer}
                onChange={(e) => setCustomIssuer(e.target.value)}
                placeholder="Mis. Pan.HARLAH.PP.DWK"
                className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Objek Surat (Pasal 4 ayat 3 huruf e)</label>
              <select
                value={objectCode}
                onChange={(e) => setObjectCode(e.target.value as 'A' | 'B')}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {PPDWK_OBJECT_CODES.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Kode Perihal (Pasal 4 ayat 3 huruf f)</label>
              <select
                value={perihalCode}
                onChange={(e) => setPerihalCode(e.target.value as '01' | '02' | '03')}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {PPDWK_PERIHAL_CODES.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Jenis Surat</label>
              <select
                value={selTypeId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelTypeId(nextId);
                  const found = letterTypes.find((t) => t.id === nextId);
                  if (found) {
                    const nm = found.name.toLowerCase();
                    if (nm.includes('undangan')) setPerihalCode('01');
                    else if (nm.includes('keputusan') || nm.includes('peraturan')) setPerihalCode('02');
                    else setPerihalCode('03');
                  }
                }}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {letterTypes.filter((t) => t.isActive).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Klasifikasi Arsip</label>
              <select
                value={selClassCode}
                onChange={(e) => setSelClassCode(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {classifications.filter((c) => c.isActive).map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Perihal / Keterangan Penggunaan</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Contoh: Undangan Rapat Wali Santri"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <p className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400">
              Ketentuan amplop:{' '}
              {objectCode === 'A'
                ? 'Surat internal (A) diberikan tanpa amplop.'
                : 'Surat eksternal (B) wajib amplop ber-kop, tujuan diawali "Kepada" tanpa "Yth".'}
            </p>
          </div>

          {canManageNumbering(user.role) && (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={issuing}
                onClick={() => handleIssue('reservasi')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Hash className="w-3.5 h-3.5" />
                Reservasi Nomor
              </button>
              <button
                type="button"
                disabled={issuing}
                onClick={() => handleIssue('terbit')}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Terbitkan Nomor Sekarang
              </button>
            </div>
          )}
        </div>
      </div>

      {/* History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Riwayat Penggunaan & Reservasi Nomor Surat</h3>
        </div>
        {history.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">Belum ada nomor surat yang diterbitkan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Nomor Surat</th>
                  <th className="py-2.5 px-3">Urut</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Perihal / Alasan Batal</th>
                  <th className="py-2.5 px-3">Penerbit</th>
                  <th className="py-2.5 px-3">Waktu</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold">{h.letterNumber}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{h.sequenceNumber}</td>
                    <td className="py-2.5 px-3 font-medium">
                      {h.status === 'terbit' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Terbit</span>
                      ) : h.status === 'reservasi' ? (
                        <span className="text-amber-600 dark:text-amber-400">Reservasi</span>
                      ) : (
                        <span className="text-red-600 dark:text-red-400">Dibatalkan</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs truncate">
                      {h.status === 'batal' ? `Batal: ${h.cancelReason || '-'}` : h.subject || '-'}
                    </td>
                    <td className="py-2.5 px-3">{h.issuedByName}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">
                      {formatWaktuIndonesia(h.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {h.status !== 'batal' && canManageNumbering(user.role) && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(h)}
                          className="inline-flex items-center gap-1 text-red-600 hover:underline cursor-pointer"
                        >
                          <Ban className="w-3 h-3" />
                          Batalkan
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCancelNumber}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold">Batalkan Nomor Surat</h3>
            <p className="text-slate-600 dark:text-slate-300">
              Nomor <strong className="font-mono">{cancelTarget.letterNumber}</strong> akan ditandai
              batal dan tidak akan diterbitkan ulang secara otomatis.
            </p>
            <div>
              <label className="block font-medium mb-1">Alasan Pembatalan *</label>
              <input
                type="text"
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Contoh: Kesalahan penulisan instansi tujuan"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                className="px-4 py-2 font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
              >
                Konfirmasi Pembatalan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
