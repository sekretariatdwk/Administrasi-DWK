import React, { useMemo, useState } from 'react';
import { Search, X, Download, ArrowUpDown, FileText } from 'lucide-react';
import type {
  ArchiveDocument,
  ArchiveRecord,
  ClassificationCode,
  LetterType,
  OrganizationalUnit,
} from '../../types/simarsip';
import { formatTanggalPendek } from '../../lib/utils';
import { exportArchivesToExcel } from '../../lib/exportUtils';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  archives: ArchiveRecord[];
  documents: ArchiveDocument[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  onSelectArchive: (archive: ArchiveRecord) => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  archives,
  documents,
  units,
  letterTypes,
  classifications,
  onSelectArchive,
}: GlobalSearchModalProps) {
  const [queryText, setQueryText] = useState('');
  const [direction, setDirection] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [unitId, setUnitId] = useState('');
  const [letterTypeId, setLetterTypeId] = useState('');
  const [classCode, setClassCode] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'subject'>('date_desc');

  const docNamesByArchive = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const d of documents) {
      const list = map.get(d.archiveId) || [];
      list.push(d.originalName.toLowerCase());
      map.set(d.archiveId, list);
    }
    return map;
  }, [documents]);

  const years = useMemo(() => {
    const set = new Set<number>(archives.map((a) => a.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [archives]);

  const results = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return archives
      .filter((a) => {
        if (direction !== 'all' && a.direction !== direction) return false;
        if (unitId && a.unitId !== unitId) return false;
        if (letterTypeId && a.letterTypeId !== letterTypeId) return false;
        if (classCode && a.classificationCode !== classCode) return false;
        if (yearFilter && String(a.year) !== yearFilter) return false;
        if (monthFilter && String(a.month) !== monthFilter) return false;
        if (dateFrom && a.letterDate < dateFrom) return false;
        if (dateTo && a.letterDate > dateTo) return false;
        if (!q) return true;

        const fileNames = (docNamesByArchive.get(a.id) || []).join(' ');
        const haystack = [
          a.archiveUid,
          a.agendaNumber,
          a.letterNumber,
          a.subject,
          a.senderName,
          a.senderInstitution,
          a.recipientName,
          a.recipientInstitution,
          a.letterTypeName,
          a.classificationCode,
          a.unitName,
          a.notes,
          a.ocrTextExcerpt,
          ...(a.tags || []),
          fileNames,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'date_asc') return a.letterDate.localeCompare(b.letterDate);
        if (sortBy === 'subject') return a.subject.localeCompare(b.subject);
        return b.letterDate.localeCompare(a.letterDate);
      });
  }, [
    archives,
    queryText,
    direction,
    unitId,
    letterTypeId,
    classCode,
    yearFilter,
    monthFilter,
    dateFrom,
    dateTo,
    sortBy,
    docNamesByArchive,
  ]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-10 sm:pt-16 overflow-y-auto">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xl">
        {/* Search Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <Search className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Cari nomor surat, agenda, ID arsip, perihal, pengirim, penerima, tag, nama file, atau isi terindeks..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
            aria-label="Tutup pencarian"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Advanced Multi-Criteria Filters */}
        <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as 'all' | 'incoming' | 'outgoing')}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="all">Semua Arah</option>
            <option value="incoming">Surat Masuk</option>
            <option value="outgoing">Surat Keluar</option>
          </select>

          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">Semua Unit</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            value={letterTypeId}
            onChange={(e) => setLetterTypeId(e.target.value)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">Semua Jenis</option>
            {letterTypes.map((lt) => (
              <option key={lt.id} value={lt.id}>
                {lt.name}
              </option>
            ))}
          </select>

          <select
            value={classCode}
            onChange={(e) => setClassCode(e.target.value)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">Klasifikasi</option>
            {classifications.map((c) => (
              <option key={c.id} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">Tahun</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">Bulan</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={String(m)}>
                Bulan {m}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="Dari tanggal"
            className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            title="Sampai tanggal"
            className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          />
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>
            Ditemukan <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{results.length}</strong> arsip
          </span>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'date_desc' | 'date_asc' | 'subject')}
                className="bg-transparent text-slate-700 dark:text-slate-300 font-medium focus:outline-none"
              >
                <option value="date_desc">Terbaru</option>
                <option value="date_asc">Terlama</option>
                <option value="subject">Abjad Perihal</option>
              </select>
            </label>
            {results.length > 0 && (
              <button
                type="button"
                onClick={() => exportArchivesToExcel(results, 'SIMARSIP_Hasil_Pencarian', 'xlsx')}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium hover:underline cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor Hasil
              </button>
            )}
          </div>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Tidak ditemukan arsip yang sesuai dengan kriteria pencarian Anda.
            </div>
          ) : (
            results.slice(0, 60).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectArchive(item);
                  onClose();
                }}
                className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.subject}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      <span className="font-mono">{item.archiveUid}</span> ·{' '}
                      <span className="font-mono">{item.letterNumber}</span> ·{' '}
                      {item.direction === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'} · {item.unitName}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                  {formatTanggalPendek(item.letterDate)}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
