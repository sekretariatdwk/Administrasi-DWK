import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  CalendarClock,
  CheckSquare,
  Copy,
  FileText,
  Package,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import type { UserAccount } from '../../types/simarsip';
import {
  PPDWK_INVENTORY_AREAS,
  PPDWK_INVENTORY_TYPES,
  PPDWK_KABAG_CHECKLIST,
  PPDWK_OBJECT_CODES,
  PPDWK_OFFICIAL_IDENTITY,
  PPDWK_PERIHAL_CODES,
  PPDWK_SATKER_LIST,
  PPDWK_SOP_SECTIONS,
} from '../../data/ppdwkRegulation';
import { buildInventoryCode, formatTanggalIndonesia, todayJakartaIso } from '../../lib/utils';
import { syncOfficialPpdwkMasterData } from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface SopAndInventoryViewProps {
  user: UserAccount;
  onRefresh: () => Promise<void>;
}

const PDF_URL =
  '/assets/aistudio/PERATURAN_NOMOR_01_TAHUN_2025_PERATURAN_KEADMINISTRASIAN_PESANTREN_94c5771e.pdf';

export function SopAndInventoryView({ user, onRefresh }: SopAndInventoryViewProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'sop' | 'inventaris' | 'satker'>('sop');
  const [sopQuery, setSopQuery] = useState('');
  const [satkerQuery, setSatkerQuery] = useState('');
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [syncing, setSyncing] = useState(false);

  // Kalkulator Tenggat H-2 / H-3 / H-7
  const [deadlineType, setDeadlineType] = useState<'tugas' | 'rekomendasi' | 'kunjungan'>('tugas');
  const [eventDate, setEventDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return d.toISOString().slice(0, 10);
  });

  // Generator Kode Inventaris Sarana (BAB IV, Pasal 20)
  const [invSatker, setInvSatker] = useState('PP.DWK');
  const [invType, setInvType] = useState('C');
  const [invArea, setInvArea] = useState('4');
  const [invRoom, setInvRoom] = useState('18');
  const [invMonth, setInvMonth] = useState(new Date().getMonth() + 1);
  const [invSeq, setInvSeq] = useState(1);

  const inventoryCode = useMemo(
    () =>
      buildInventoryCode({
        satkerCode: invSatker,
        typeCode: invType,
        areaCode: invArea,
        roomNumber: invRoom,
        month: invMonth,
        seq: invSeq,
      }),
    [invSatker, invType, invArea, invRoom, invMonth, invSeq]
  );

  const deadlineCalc = useMemo(() => {
    const offsetDays = deadlineType === 'tugas' ? 2 : deadlineType === 'rekomendasi' ? 3 : 7;
    const pasalRef =
      deadlineType === 'tugas'
        ? 'Pasal 42 ayat 5'
        : deadlineType === 'rekomendasi'
        ? 'Pasal 38 ayat 1'
        : 'Pasal 39 ayat 1';
    const target = eventDate ? new Date(`${eventDate}T00:00:00+07:00`) : new Date();
    const due = new Date(target.getTime());
    due.setDate(due.getDate() - offsetDays);
    const today = new Date(`${todayJakartaIso()}T00:00:00+07:00`);
    const daysLeft = Math.floor((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return { offsetDays, pasalRef, due, daysLeft };
  }, [deadlineType, eventDate]);

  const filteredSop = useMemo(() => {
    const q = sopQuery.trim().toLowerCase();
    if (!q) return PPDWK_SOP_SECTIONS;
    return PPDWK_SOP_SECTIONS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.pasal.toLowerCase().includes(q) ||
        s.points.some((p) => p.toLowerCase().includes(q))
    );
  }, [sopQuery]);

  const filteredSatker = useMemo(() => {
    const q = satkerQuery.trim().toLowerCase();
    if (!q) return PPDWK_SATKER_LIST;
    return PPDWK_SATKER_LIST.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [satkerQuery]);

  const handleSyncOfficialData = async () => {
    setSyncing(true);
    try {
      const res = await syncOfficialPpdwkMasterData(user);
      await onRefresh();
      showToast(
        `Sinkronisasi selesai: ${res.satkerCount} satker, ${res.letterTypeCount} jenis surat, ${res.classificationCount} klasifikasi (retensi 3 tahun), kop surat & format nomor resmi.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan data master.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyInv = async () => {
    await navigator.clipboard.writeText(inventoryCode);
    showToast(`Kode inventaris "${inventoryCode}" disalin.`, 'success');
  };

  const checkedCount = Object.values(checkedItems).filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookMarked className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            Pedoman Administrasi & SOP Resmi
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {PPDWK_OFFICIAL_IDENTITY.regulationTitle} — {PPDWK_OFFICIAL_IDENTITY.regulationSubtitle}{' '}
            (ditetapkan di {PPDWK_OFFICIAL_IDENTITY.regulationCity},{' '}
            {PPDWK_OFFICIAL_IDENTITY.regulationIssuedDate})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={PDF_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            Buka PDF Peraturan
          </a>
          {user.role === 'super_admin' && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncOfficialData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Sinkronkan Data Master Resmi'}
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit text-xs font-semibold">
        <button
          type="button"
          onClick={() => setTab('sop')}
          className={`px-3.5 py-1.5 rounded-md cursor-pointer transition-colors ${
            tab === 'sop'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          SOP & Tenggat Waktu
        </button>
        <button
          type="button"
          onClick={() => setTab('inventaris')}
          className={`px-3.5 py-1.5 rounded-md cursor-pointer transition-colors ${
            tab === 'inventaris'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Kode Inventaris Sarana
        </button>
        <button
          type="button"
          onClick={() => setTab('satker')}
          className={`px-3.5 py-1.5 rounded-md cursor-pointer transition-colors ${
            tab === 'satker'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          26 Kode Satker & Penomoran
        </button>
      </div>

      {/* TAB 1: SOP & TENGGAT */}
      {tab === 'sop' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-4">
            {/* Kalkulator Tenggat Waktu */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">Kalkulator Tenggat Pengajuan Surat</h3>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block font-medium mb-1">Jenis Pengajuan</label>
                  <select
                    value={deadlineType}
                    onChange={(e) =>
                      setDeadlineType(e.target.value as 'tugas' | 'rekomendasi' | 'kunjungan')
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="tugas">Surat Tugas (Minimal H-2 — Pasal 42)</option>
                    <option value="rekomendasi">
                      Surat Rekomendasi Kegiatan (Minimal H-3 — Pasal 38)
                    </option>
                    <option value="kunjungan">
                      Surat Permohonan Kunjungan / Tamu (Minimal H-7 — Pasal 39)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Tanggal Kegiatan / Keberangkatan</label>
                  <input
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <p className="text-[11px] text-slate-500">
                  Batas akhir masuk Sekretariat ({deadlineCalc.pasalRef}):
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatTanggalIndonesia(deadlineCalc.due)}
                </p>
                <p
                  className={`text-[11px] font-semibold ${
                    deadlineCalc.daysLeft < 0
                      ? 'text-red-600 dark:text-red-400'
                      : deadlineCalc.daysLeft === 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {deadlineCalc.daysLeft < 0
                    ? `Sudah melewati batas waktu ${Math.abs(deadlineCalc.daysLeft)} hari.`
                    : deadlineCalc.daysLeft === 0
                    ? 'Batas akhir pengajuan adalah HARI INI.'
                    : `Tersisa ${deadlineCalc.daysLeft} hari lagi (H-${deadlineCalc.offsetDays}).`}
                </p>
              </div>
            </div>

            {/* Checklist Kabag Admin */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  Checklist Pemeriksaan Kabag Administrasi & Regulasi (Pasal 5 & 7)
                </h3>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                  {checkedCount}/{PPDWK_KABAG_CHECKLIST.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {PPDWK_KABAG_CHECKLIST.map((item, idx) => {
                  const checked = Boolean(checkedItems[idx]);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className={`w-full flex items-start gap-2.5 text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                        checked
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/40 text-slate-500 line-through'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <span>{item}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Search & SOP Cards */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Ringkasan Ketentuan BAB I – IX</h3>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sopQuery}
                  onChange={(e) => setSopQuery(e.target.value)}
                  placeholder="Cari pasal, aturan, atau SOP..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {filteredSop.map((sec) => (
                <div
                  key={sec.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                        {sec.bab} · {sec.pasal}
                      </p>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {sec.title}
                      </h4>
                    </div>
                    {sec.deadlineBadge && (
                      <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                        {sec.deadlineBadge}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-500 dark:text-slate-400">{sec.summary}</p>
                  <ul className="space-y-1.5 list-disc pl-4 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {sec.points.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GENERATOR KODE INVENTARIS SARANA */}
      {tab === 'inventaris' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">
                Generator Kode Inventaris Sarana & Prasarana (BAB IV, Pasal 20)
              </h3>
            </div>
            <p className="text-slate-500">
              Format resmi: <span className="font-mono font-semibold">INV-Satker/Jenis/Lokasi/Bulan/NoUrut</span>{' '}
              (contoh: <span className="font-mono">INV-PP.DWK/C/4-18/5/0001</span>).
            </p>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1">Satuan Kerja Pemilik</label>
                <select
                  value={invSatker}
                  onChange={(e) => setInvSatker(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {PPDWK_SATKER_LIST.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Jenis Barang</label>
                <select
                  value={invType}
                  onChange={(e) => setInvType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {PPDWK_INVENTORY_TYPES.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code} — {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Area Lokasi</label>
                <select
                  value={invArea}
                  onChange={(e) => setInvArea(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {PPDWK_INVENTORY_AREAS.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Nomor Ruangan</label>
                <input
                  type="text"
                  value={invRoom}
                  onChange={(e) => setInvRoom(e.target.value)}
                  placeholder="Mis. 18"
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Bulan Perolehan (angka 1–12)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={invMonth}
                  onChange={(e) => setInvMonth(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Nomor Urut (4 digit)</label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={invSeq}
                  onChange={(e) => setInvSeq(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Hasil Kode Inventaris Resmi
              </p>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xl font-bold text-emerald-800 dark:text-emerald-300 tracking-wide break-all">
                {inventoryCode}
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Barang yang belum dicatat dan diberi kode inventaris tidak diperbolehkan digunakan,
                dipindahtangankan, dipinjamkan, atau dihapuskan (Pasal 18–19).
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyInv}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              Salin Kode Inventaris
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: 26 KODE SATKER & PENOMORAN */}
      {tab === 'satker' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
              <h3 className="text-sm font-semibold">Kode Objek Surat (Pasal 4 ayat 3 huruf e)</h3>
              {PPDWK_OBJECT_CODES.map((o) => (
                <div key={o.code} className="pt-2 border-t border-slate-100 dark:border-slate-800 first:border-0 first:pt-0">
                  <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {o.label}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">{o.description}</p>
                  <p className="text-[11px] text-slate-500">{o.envelopeRule}</p>
                </div>
              ))}
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
              <h3 className="text-sm font-semibold">Kode Perihal Surat (Pasal 4 ayat 3 huruf f)</h3>
              {PPDWK_PERIHAL_CODES.map((p) => (
                <div key={p.code} className="pt-2 border-t border-slate-100 dark:border-slate-800 first:border-0 first:pt-0">
                  <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {p.label}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">{p.description}</p>
                </div>
              ))}
              <p className="text-[11px] text-slate-500 pt-1">
                Kepanitiaan: <span className="font-mono">Pan.+ Nama Kegiatan + Kode pembentuk kepanitiaan</span>
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                Daftar 26 Satuan Kerja (Satker) Resmi PP DWK
              </h3>
              <input
                type="text"
                value={satkerQuery}
                onChange={(e) => setSatkerQuery(e.target.value)}
                placeholder="Cari kode atau nama satker..."
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-4 w-12">No</th>
                    <th className="py-2.5 px-3">Kode Resmi</th>
                    <th className="py-2.5 px-3">Satuan Kerja</th>
                    <th className="py-2.5 px-4">Kategori</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSatker.map((s, idx) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {s.code}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {s.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{s.category}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
