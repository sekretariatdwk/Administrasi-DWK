import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Columns3,
  Download,
  FileText,
  Printer,
  ChevronLeft,
  ChevronRight,
  Archive,
} from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  type ArchiveRecord,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
} from '../../types/simarsip';
import { canEditArchive, formatTanggalPendek } from '../../lib/utils';
import { exportArchivesToExcel, exportReportPdf } from '../../lib/exportUtils';
import { updateArchiveRecord } from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface RegisterViewProps {
  user: UserAccount;
  archives: ArchiveRecord[];
  units: OrganizationalUnit[];
  settings: SystemSettings | null;
  onOpenDetail: (archive: ArchiveRecord) => void;
  onRefresh: () => Promise<void>;
}

const PAGE_SIZE = 20;

export function RegisterView({
  user,
  archives,
  units,
  settings,
  onOpenDetail,
  onRefresh,
}: RegisterViewProps) {
  const { showToast } = useToast();
  const [directionFilter, setDirectionFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [unitFilter, setUnitFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [sortField, setSortField] = useState<'letterDate' | 'agendaNumber' | 'letterNumber'>('letterDate');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showColMenu, setShowColMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    agenda: true,
    letterNumber: true,
    date: true,
    subject: true,
    party: true,
    type: true,
    unit: true,
    status: true,
  });

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return archives
      .filter((a) => a.lifecycleStatus !== 'sampah')
      .filter((a) => (directionFilter === 'all' ? true : a.direction === directionFilter))
      .filter((a) => (unitFilter ? a.unitId === unitFilter : true))
      .filter((a) => {
        if (!q) return true;
        return (
          a.agendaNumber.toLowerCase().includes(q) ||
          a.letterNumber.toLowerCase().includes(q) ||
          a.subject.toLowerCase().includes(q) ||
          (a.senderInstitution || '').toLowerCase().includes(q) ||
          (a.recipientInstitution || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const va = String(a[sortField] || '');
        const vb = String(b[sortField] || '');
        return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      });
  }, [archives, directionFilter, unitFilter, searchText, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const toggleSort = (field: typeof sortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const handleBulkMarkArchived = async () => {
    const targets = filtered.filter((r) => selectedIds.has(r.id));
    if (targets.length === 0) return;
    for (const r of targets) {
      await updateArchiveRecord(user, r, { archiveStatus: 'diarsipkan' });
    }
    setSelectedIds(new Set());
    await onRefresh();
    showToast(`${targets.length} entri register ditandai Terarsip.`, 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Register Surat (Buku Agenda Digital)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {filtered.length} entri agenda terverifikasi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5" />
              Kolom
            </button>
            {showColMenu && (
              <div className="absolute right-0 mt-1 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-2 z-20 space-y-1 text-xs">
                {Object.entries(visibleCols).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-2 px-1.5 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={v}
                      onChange={() =>
                        setVisibleCols((prev) => ({
                          ...prev,
                          [k]: !prev[k as keyof typeof visibleCols],
                        }))
                      }
                    />
                    <span className="capitalize">{k}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => exportArchivesToExcel(filtered, 'SIMARSIP_Register_Agenda', 'xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportPdf({
                title: 'Buku Register Agenda Persuratan',
                periodLabel:
                  directionFilter === 'all'
                    ? 'Surat Masuk & Keluar'
                    : directionFilter === 'incoming'
                    ? 'Surat Masuk'
                    : 'Surat Keluar',
                records: filtered,
                settings,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Register
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2.5 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'incoming', label: 'Surat Masuk' },
            { id: 'outgoing', label: 'Surat Keluar' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setDirectionFilter(tab.id as typeof directionFilter);
                setPage(1);
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                directionFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={unitFilter}
          onChange={(e) => {
            setUnitFilter(e.target.value);
            setPage(1);
          }}
          className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Unit Kerja</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value);
            setPage(1);
          }}
          placeholder="Saring register..."
          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        />

        {selectedIds.size > 0 && canEditArchive(user.role) && (
          <button
            type="button"
            onClick={handleBulkMarkArchived}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            Arsipkan ({selectedIds.size})
          </button>
        )}
      </div>

      {/* Sticky Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 uppercase">
              <tr>
                <th className="py-3 pl-4 pr-2 w-8 no-print">
                  <input
                    type="checkbox"
                    checked={pagedRows.length > 0 && pagedRows.every((r) => selectedIds.has(r.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(pagedRows.map((r) => r.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </th>
                <th className="py-3 px-2 w-10">No</th>
                {visibleCols.agenda && (
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('agendaNumber')}
                      className="inline-flex items-center gap-1 cursor-pointer"
                    >
                      No. Agenda <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.letterNumber && (
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('letterNumber')}
                      className="inline-flex items-center gap-1 cursor-pointer"
                    >
                      No. Surat <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.date && (
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('letterDate')}
                      className="inline-flex items-center gap-1 cursor-pointer"
                    >
                      Tanggal <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.subject && <th className="py-3 px-3">Perihal</th>}
                {visibleCols.party && <th className="py-3 px-3">Pengirim / Tujuan</th>}
                {visibleCols.type && <th className="py-3 px-3">Jenis</th>}
                {visibleCols.unit && <th className="py-3 px-3">Unit Kerja</th>}
                {visibleCols.status && <th className="py-3 px-3">Status Arsip</th>}
                <th className="py-3 pl-3 pr-4 text-right no-print">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {pagedRows.map((rec, idx) => (
                <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pl-4 pr-2 no-print">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(rec.id)}
                      onChange={() =>
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(rec.id)) next.delete(rec.id);
                          else next.add(rec.id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="py-2.5 px-2 font-mono tabular-nums text-slate-400">
                    {(safePage - 1) * PAGE_SIZE + idx + 1}
                  </td>
                  {visibleCols.agenda && (
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">{rec.agendaNumber}</td>
                  )}
                  {visibleCols.letterNumber && (
                    <td className="py-2.5 px-3 font-mono font-semibold whitespace-nowrap">
                      {rec.letterNumber}
                    </td>
                  )}
                  {visibleCols.date && (
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      {formatTanggalPendek(rec.letterDate)}
                    </td>
                  )}
                  {visibleCols.subject && (
                    <td className="py-2.5 px-3 max-w-xs truncate font-medium">{rec.subject}</td>
                  )}
                  {visibleCols.party && (
                    <td className="py-2.5 px-3 max-w-[180px] truncate text-slate-600 dark:text-slate-300">
                      {rec.direction === 'incoming'
                        ? rec.senderInstitution || rec.senderName || '-'
                        : rec.recipientInstitution || rec.recipientName || '-'}
                    </td>
                  )}
                  {visibleCols.type && <td className="py-2.5 px-3 whitespace-nowrap">{rec.letterTypeName}</td>}
                  {visibleCols.unit && <td className="py-2.5 px-3 whitespace-nowrap">{rec.unitName}</td>}
                  {visibleCols.status && (
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {ARCHIVE_STATUS_LABELS[rec.archiveStatus]}
                    </td>
                  )}
                  <td className="py-2.5 pl-3 pr-4 text-right no-print">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(rec)}
                      className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline cursor-pointer"
                    >
                      Buka
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 no-print">
          <span>
            Halaman <strong className="tabular-nums">{safePage}</strong> dari{' '}
            <strong className="tabular-nums">{totalPages}</strong> ({filtered.length} data)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
