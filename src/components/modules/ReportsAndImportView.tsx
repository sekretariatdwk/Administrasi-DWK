import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Download, FileSpreadsheet, FileText, Printer, Upload, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  DISPOSITION_STATUS_LABELS,
  type ArchiveRecord,
  type Disposition,
  type LetterType,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
} from '../../types/simarsip';
import { canCreateArchive, formatTanggalIndonesia, formatTanggalPendek } from '../../lib/utils';
import {
  downloadImportTemplateExcel,
  exportArchivesToExcel,
  exportReportPdf,
  parseImportSpreadsheet,
} from '../../lib/exportUtils';
import { uploadVaultFile } from '../../lib/apiClient';
import { createArchiveRecord, saveArchiveDocumentMetadata, updateArchiveRecord } from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface ReportsAndImportViewProps {
  mode: 'rekapitulasi-surat' | 'statistik-persuratan' | 'ekspor-data';
  user: UserAccount;
  archives: ArchiveRecord[];
  dispositions: Disposition[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  settings: SystemSettings | null;
  onRefresh: () => Promise<void>;
}

const COLORS = ['#047857', '#0f172a', '#0284c7', '#d97706', '#64748b'];

interface ParsedImportRow {
  rowNum: number;
  direction: 'incoming' | 'outgoing';
  agendaNumber: string;
  letterNumber: string;
  letterDate: string;
  receivedOrSentDate: string;
  subject: string;
  senderName: string;
  senderInstitution: string;
  recipientName: string;
  recipientInstitution: string;
  letterTypeName: string;
  classificationCode: string;
  unitName: string;
  priority: ArchiveRecord['priority'];
  confidentiality: ArchiveRecord['confidentiality'];
  physicalLocation: string;
  tags: string[];
  notes: string;
  errors: string[];
  duplicateRecord?: ArchiveRecord;
}

export function ReportsAndImportView({
  mode,
  user,
  archives,
  dispositions,
  units,
  letterTypes,
  settings,
  onRefresh,
}: ReportsAndImportViewProps) {
  const { showToast } = useToast();

  // Report Filters
  const [periodType, setPeriodType] = useState<'harian' | 'bulanan' | 'tahunan' | 'rentang'>('tahunan');
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()));
  const [monthFilter, setMonthFilter] = useState(String(new Date().getMonth() + 1));
  const [dayFilter, setDayFilter] = useState(new Date().toISOString().slice(0, 10));
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [unitFilter, setUnitFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [archiveStatusFilter, setArchiveStatusFilter] = useState<'all' | 'diarsipkan' | 'belum_diarsipkan'>('all');

  // Legacy Import State
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'update'>('skip');
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    imported: number;
    skipped: number;
    failed: number;
    matchedFiles: number;
  } | null>(null);
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);

  const activeArchives = useMemo(
    () => archives.filter((a) => a.lifecycleStatus !== 'sampah'),
    [archives]
  );

  const filteredReport = useMemo(() => {
    return activeArchives.filter((a) => {
      if (directionFilter !== 'all' && a.direction !== directionFilter) return false;
      if (unitFilter && a.unitId !== unitFilter) return false;
      if (typeFilter && a.letterTypeId !== typeFilter) return false;
      if (archiveStatusFilter !== 'all' && a.archiveStatus !== archiveStatusFilter) return false;
      if (periodType === 'harian' && a.letterDate !== dayFilter) return false;
      if (
        periodType === 'bulanan' &&
        (String(a.year) !== yearFilter || String(a.month) !== monthFilter)
      ) {
        return false;
      }
      if (periodType === 'tahunan' && String(a.year) !== yearFilter) return false;
      if (periodType === 'rentang') {
        if (dateFrom && a.letterDate < dateFrom) return false;
        if (dateTo && a.letterDate > dateTo) return false;
      }
      return true;
    });
  }, [
    activeArchives,
    directionFilter,
    unitFilter,
    typeFilter,
    archiveStatusFilter,
    periodType,
    dayFilter,
    yearFilter,
    monthFilter,
    dateFrom,
    dateTo,
  ]);

  const periodLabel = useMemo(() => {
    if (periodType === 'harian') return `Harian (${formatTanggalIndonesia(dayFilter)})`;
    if (periodType === 'bulanan') return `Bulan ${monthFilter}/${yearFilter}`;
    if (periodType === 'tahunan') return `Tahun ${yearFilter}`;
    return `Rentang ${dateFrom || '...'} s/d ${dateTo || '...'}`;
  }, [periodType, dayFilter, monthFilter, yearFilter, dateFrom, dateTo]);

  // Statistics datasets
  const monthlyStats = useMemo(() => {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const y = Number(yearFilter) || new Date().getFullYear();
    return names.map((name, idx) => {
      const m = idx + 1;
      return {
        name,
        Masuk: activeArchives.filter((a) => a.year === y && a.month === m && a.direction === 'incoming').length,
        Keluar: activeArchives.filter((a) => a.year === y && a.month === m && a.direction === 'outgoing').length,
      };
    });
  }, [activeArchives, yearFilter]);

  const confidentialityStats = useMemo(() => {
    return (['biasa', 'terbatas', 'rahasia', 'sangat_rahasia'] as const).map((k) => ({
      name: CONFIDENTIALITY_LABELS[k],
      value: activeArchives.filter((a) => a.confidentiality === k).length,
    }));
  }, [activeArchives]);

  const dispositionStats = useMemo(() => {
    return (['menunggu', 'diterima', 'dalam_proses', 'selesai'] as const).map((s) => ({
      name: DISPOSITION_STATUS_LABELS[s],
      Jumlah: dispositions.filter((d) => d.status === s).length,
    }));
  }, [dispositions]);

  const handleUploadSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await parseImportSpreadsheet(file);
      const parsed: ParsedImportRow[] = raw.map((row, idx) => {
        const errors: string[] = [];
        const kategori = (row['Kategori'] || '').toLowerCase();
        const direction: 'incoming' | 'outgoing' = kategori.includes('keluar')
          ? 'outgoing'
          : 'incoming';
        const letterNumber = row['Nomor Surat'] || '';
        const subject = row['Perihal'] || '';
        const letterDate = row['Tanggal Surat (YYYY-MM-DD)'] || row['Tanggal Surat'] || '';
        const agendaNumber =
          row['Nomor Agenda'] ||
          `IMP-${direction === 'incoming' ? 'M' : 'K'}/${new Date().getFullYear()}/${idx + 1}`;

        if (!letterNumber) errors.push('Nomor Surat kosong');
        if (!subject) errors.push('Perihal kosong');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(letterDate)) {
          errors.push('Tanggal harus YYYY-MM-DD');
        }

        const duplicateRecord = archives.find(
          (a) =>
            a.lifecycleStatus !== 'sampah' &&
            a.letterNumber.trim().toLowerCase() === letterNumber.trim().toLowerCase()
        );

        return {
          rowNum: idx + 2,
          direction,
          agendaNumber,
          letterNumber,
          letterDate,
          receivedOrSentDate: row['Tanggal Terima/Kirim (YYYY-MM-DD)'] || letterDate,
          subject,
          senderName: row['Nama Pengirim'] || '',
          senderInstitution: row['Instansi Pengirim'] || '',
          recipientName: row['Nama Penerima'] || '',
          recipientInstitution: row['Instansi Tujuan'] || '',
          letterTypeName: row['Jenis Surat'] || 'Surat Lainnya',
          classificationCode: row['Kode Klasifikasi'] || 'A-01',
          unitName: row['Unit Kerja'] || units[0]?.name || 'Sekretariat Pusat',
          priority: (['biasa', 'penting', 'segera', 'sangat_segera'].includes(
            (row['Kepentingan'] || '').toLowerCase()
          )
            ? row['Kepentingan'].toLowerCase()
            : 'biasa') as ArchiveRecord['priority'],
          confidentiality: (['biasa', 'terbatas', 'rahasia', 'sangat_rahasia'].includes(
            (row['Kerahasiaan'] || '').toLowerCase()
          )
            ? row['Kerahasiaan'].toLowerCase()
            : 'biasa') as ArchiveRecord['confidentiality'],
          physicalLocation: row['Lokasi Fisik'] || '',
          tags: (row['Tag'] || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          notes: row['Catatan'] || '',
          errors,
          duplicateRecord,
        };
      });

      setImportRows(parsed);
      setImportSummary(null);
      showToast(`${parsed.length} baris berhasil dipindai untuk pratinjau.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.', 'error');
    }
  };

  const handleRunImport = async () => {
    if (importRows.length === 0) return;
    setImporting(true);
    let imported = 0;
    let skipped = 0;
    let failed = 0;
    let matchedFiles = 0;

    for (const row of importRows) {
      if (row.errors.length > 0) {
        failed += 1;
        continue;
      }
      if (row.duplicateRecord && duplicatePolicy === 'skip') {
        skipped += 1;
        continue;
      }

      try {
        const matchedUnit =
          units.find((u) => u.name.toLowerCase() === row.unitName.toLowerCase()) || units[0];
        const matchedType =
          letterTypes.find((t) => t.name.toLowerCase() === row.letterTypeName.toLowerCase()) ||
          letterTypes[0];
        const parsedD = new Date(`${row.letterDate}T00:00:00`);
        const year = parsedD.getFullYear() || new Date().getFullYear();
        const month = parsedD.getMonth() + 1 || 1;

        let targetArchiveId = '';
        if (row.duplicateRecord && duplicatePolicy === 'update') {
          await updateArchiveRecord(user, row.duplicateRecord, {
            subject: row.subject,
            senderName: row.senderName || undefined,
            senderInstitution: row.senderInstitution || undefined,
            recipientName: row.recipientName || undefined,
            recipientInstitution: row.recipientInstitution || undefined,
            physicalLocation: row.physicalLocation || undefined,
            notes: row.notes || undefined,
          });
          targetArchiveId = row.duplicateRecord.id;
        } else {
          const created = await createArchiveRecord(user, {
            direction: row.direction,
            agendaNumber: row.agendaNumber,
            letterNumber: row.letterNumber,
            letterDate: row.letterDate,
            receivedOrSentDate: row.receivedOrSentDate,
            senderName: row.senderName || undefined,
            senderInstitution: row.senderInstitution || undefined,
            recipientName: row.recipientName || undefined,
            recipientInstitution: row.recipientInstitution || undefined,
            subject: row.subject,
            letterTypeId: matchedType?.id || 'lt_lainnya',
            letterTypeName: matchedType?.name || row.letterTypeName,
            classificationCode: row.classificationCode,
            unitId: matchedUnit?.id || 'unit_sekretariat',
            unitName: matchedUnit?.name || row.unitName,
            year,
            month,
            priority: row.priority,
            confidentiality: row.confidentiality,
            followUpStatus: 'selesai',
            archiveStatus: 'diarsipkan',
            lifecycleStatus: 'aktif',
            physicalLocation: row.physicalLocation || undefined,
            tags: row.tags,
            notes: row.notes || undefined,
            isFavorite: false,
          });
          targetArchiveId = created.id;
        }

        // Match bulk files by letterNumber normalized token
        const normNum = row.letterNumber.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        const matchingFile = bulkFiles.find((f) =>
          f.name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().includes(normNum)
        );
        if (matchingFile && targetArchiveId) {
          const uploaded = await uploadVaultFile(matchingFile);
          await saveArchiveDocumentMetadata(user, {
            archiveId: targetArchiveId,
            fileId: uploaded.fileId,
            accessKey: uploaded.accessKey,
            originalName: uploaded.originalName,
            mimeType: uploaded.mimeType,
            sizeBytes: uploaded.sizeBytes,
            sha256: uploaded.sha256,
            docRole: 'utama',
            version: 1,
            confidentiality: row.confidentiality,
            isRestrictedConfidential:
              row.confidentiality === 'rahasia' || row.confidentiality === 'sangat_rahasia',
            unitId: matchedUnit?.id || 'unit_sekretariat',
          });
          matchedFiles += 1;
        }

        imported += 1;
      } catch {
        failed += 1;
      }
    }

    setImporting(false);
    setImportSummary({ imported, skipped, failed, matchedFiles });
    await onRefresh();
    showToast(`Impor selesai: ${imported} berhasil, ${skipped} dilewati, ${failed} gagal.`, 'success');
  };

  if (mode === 'statistik-persuratan') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Statistik Persuratan & Analitik Arsip</h2>
            <p className="text-xs text-slate-500">
              Visualisasi volume persuratan, tingkat kerahasiaan, dan penyelesaian disposisi.
            </p>
          </div>
          <input
            type="number"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="w-28 px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        </div>

        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">Tren Surat Masuk & Keluar ({yearFilter})</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyStats}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Masuk" fill="#047857" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Keluar" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">Klasifikasi Kerahasiaan</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={confidentialityStats} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78}>
                    {confidentialityStats.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1 text-xs">
              {confidentialityStats.map((s) => (
                <div key={s.name} className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">{s.name}</span>
                  <span className="font-mono tabular-nums font-semibold">{s.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">Status Penyelesaian Disposisi</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {dispositionStats.map((d) => (
                <div key={d.name} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">{d.name}</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{d.Jumlah}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'ekspor-data') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-bold">Ekspor Data & Impor Arsip Lama</h2>
          <p className="text-xs text-slate-500">
            Ekspor seluruh register ke Excel, PDF, atau CSV serta migrasi arsip lama secara massal.
          </p>
        </div>

        {/* Export Cards */}
        <div className="grid sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => exportArchivesToExcel(activeArchives, 'SIMARSIP_Semua_Arsip', 'xlsx')}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600 rounded-xl p-5 space-y-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
            <p className="text-sm font-semibold">Ekspor Excel (.xlsx)</p>
            <p className="text-xs text-slate-500">
              Seluruh metadata surat masuk & keluar ({activeArchives.length} baris).
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              exportReportPdf({
                title: 'Laporan Lengkap Arsip Persuratan',
                periodLabel: 'Semua Periode',
                records: activeArchives,
                settings,
              })
            }
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600 rounded-xl p-5 space-y-2 cursor-pointer"
          >
            <FileText className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
            <p className="text-sm font-semibold">Ekspor PDF Resmi (Kop Lembaga)</p>
            <p className="text-xs text-slate-500">
              Dokumen laporan siap cetak lengkap dengan kop lembaga dan ruang tanda tangan.
            </p>
          </button>

          <button
            type="button"
            onClick={() => exportArchivesToExcel(activeArchives, 'SIMARSIP_Semua_Arsip', 'csv')}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600 rounded-xl p-5 space-y-2 cursor-pointer"
          >
            <Download className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
            <p className="text-sm font-semibold">Ekspor CSV</p>
            <p className="text-xs text-slate-500">
              Format tabular ringan untuk integrasi sistem eksternal.
            </p>
          </button>
        </div>

        {/* Legacy Archive Import */}
        {canCreateArchive(user.role) && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Impor Arsip Lama (Excel / CSV + Lampiran Massal)</h3>
                <p className="text-slate-500">
                  Validasi format per baris, deteksi nomor surat ganda, dan pencocokan file otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadImportTemplateExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Template Excel
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="p-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950/40 block">
                <p className="font-semibold flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-emerald-700" />
                  1. Pilih File Excel / CSV Metadata
                </p>
                <p className="text-slate-500 mt-1">Format .xlsx, .xls, atau .csv sesuai template.</p>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleUploadSpreadsheet}
                />
              </label>

              <label className="p-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950/40 block">
                <p className="font-semibold flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-emerald-700" />
                  2. Unggah Dokumen Massal ({bulkFiles.length} file)
                </p>
                <p className="text-slate-500 mt-1">
                  Nama file yang mengandung nomor surat akan dicocokkan otomatis.
                </p>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                  className="hidden"
                  onChange={(e) => setBulkFiles(Array.from(e.target.files || []))}
                />
              </label>
            </div>

            {importRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span>
                      Total baris: <strong>{importRows.length}</strong>
                    </span>
                    <span className="text-amber-600">
                      Duplikat: <strong>{importRows.filter((r) => r.duplicateRecord).length}</strong>
                    </span>
                    <span className="text-red-600">
                      Error format: <strong>{importRows.filter((r) => r.errors.length > 0).length}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={duplicatePolicy}
                      onChange={(e) => setDuplicatePolicy(e.target.value as 'skip' | 'update')}
                      className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value="skip">Lewati Data Duplikat</option>
                      <option value="update">Perbarui Data Duplikat</option>
                    </select>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleRunImport}
                      className="px-4 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {importing ? 'Mengimpor...' : 'Jalankan Impor Data'}
                    </button>
                  </div>
                </div>

                <div className="max-h-60 overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Baris</th>
                        <th className="py-2 px-3">Nomor Surat</th>
                        <th className="py-2 px-3">Tanggal</th>
                        <th className="py-2 px-3">Perihal</th>
                        <th className="py-2 px-3">Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {importRows.map((r) => (
                        <tr key={r.rowNum}>
                          <td className="py-2 px-3 font-mono">{r.rowNum}</td>
                          <td className="py-2 px-3 font-mono">{r.letterNumber}</td>
                          <td className="py-2 px-3 font-mono">{r.letterDate}</td>
                          <td className="py-2 px-3 max-w-xs truncate">{r.subject}</td>
                          <td className="py-2 px-3">
                            {r.errors.length > 0 ? (
                              <span className="text-red-600 inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> {r.errors.join(', ')}
                              </span>
                            ) : r.duplicateRecord ? (
                              <span className="text-amber-600">Duplikat nomor surat</span>
                            ) : (
                              <span className="text-emerald-700 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Siap
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {importSummary && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200">
                Ringkasan Impor: <strong>{importSummary.imported}</strong> data berhasil diimpor,{' '}
                <strong>{importSummary.matchedFiles}</strong> dokumen digital dicocokkan,{' '}
                <strong>{importSummary.skipped}</strong> duplikat dilewati,{' '}
                <strong>{importSummary.failed}</strong> baris gagal validasi.
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // rekapitulasi-surat
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold">Rekapitulasi & Laporan Persuratan</h2>
          <p className="text-xs text-slate-500">
            Filter laporan berdasarkan periode, jenis surat, unit kerja, dan status arsip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportArchivesToExcel(filteredReport, 'SIMARSIP_Rekapitulasi', 'xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => exportArchivesToExcel(filteredReport, 'SIMARSIP_Rekapitulasi', 'csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportPdf({
                title: 'Laporan Rekapitulasi Persuratan',
                periodLabel,
                records: filteredReport,
                settings,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Unduh PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Laporan
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs no-print">
        <select
          value={periodType}
          onChange={(e) => setPeriodType(e.target.value as typeof periodType)}
          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="harian">Periode Harian</option>
          <option value="bulanan">Periode Bulanan</option>
          <option value="tahunan">Periode Tahunan</option>
          <option value="rentang">Rentang Tanggal</option>
        </select>

        {periodType === 'harian' && (
          <input
            type="date"
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        )}
        {periodType === 'bulanan' && (
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={String(m)}>
                Bulan {m}
              </option>
            ))}
          </select>
        )}
        {(periodType === 'bulanan' || periodType === 'tahunan') && (
          <input
            type="number"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        )}
        {periodType === 'rentang' && (
          <>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </>
        )}

        <select
          value={directionFilter}
          onChange={(e) => setDirectionFilter(e.target.value as typeof directionFilter)}
          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">Masuk & Keluar</option>
          <option value="incoming">Surat Masuk</option>
          <option value="outgoing">Surat Keluar</option>
        </select>

        <select
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Unit</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="">Semua Jenis</option>
          {letterTypes.map((lt) => (
            <option key={lt.id} value={lt.id}>
              {lt.name}
            </option>
          ))}
        </select>

        <select
          value={archiveStatusFilter}
          onChange={(e) => setArchiveStatusFilter(e.target.value as typeof archiveStatusFilter)}
          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">Semua Status Arsip</option>
          <option value="diarsipkan">Terarsip</option>
          <option value="belum_diarsipkan">Belum Diarsipkan</option>
        </select>
      </div>

      {/* Printable Report Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        {/* Letterhead */}
        <div className="text-center border-b-2 border-slate-800 dark:border-slate-600 pb-3 space-y-0.5">
          <p className="text-sm font-bold uppercase tracking-wide">
            {settings?.kopHeaderLine1 || settings?.institutionName || 'LEMBAGA PENDIDIKAN'}
          </p>
          <p className="text-xs font-semibold">
            {settings?.kopHeaderLine2 || 'LAPORAN REKAPITULASI PERSURATAN DAN ARSIP DIGITAL'}
          </p>
          <p className="text-[11px] text-slate-500">
            {settings?.kopHeaderLine3 || settings?.institutionAddress || ''}
          </p>
        </div>

        <div className="flex justify-between text-xs text-slate-500">
          <span>Periode: {periodLabel}</span>
          <span>Total Data: {filteredReport.length} · Dicetak: {formatTanggalIndonesia(new Date())}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-y border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <th className="py-2 px-2">No</th>
                <th className="py-2 px-2">No. Agenda</th>
                <th className="py-2 px-2">No. Surat</th>
                <th className="py-2 px-2">Tanggal</th>
                <th className="py-2 px-2">Arah</th>
                <th className="py-2 px-2">Perihal</th>
                <th className="py-2 px-2">Unit</th>
                <th className="py-2 px-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredReport.map((r, i) => (
                <tr key={r.id}>
                  <td className="py-2 px-2 font-mono">{i + 1}</td>
                  <td className="py-2 px-2 font-mono whitespace-nowrap">{r.agendaNumber}</td>
                  <td className="py-2 px-2 font-mono whitespace-nowrap">{r.letterNumber}</td>
                  <td className="py-2 px-2 font-mono whitespace-nowrap">
                    {formatTanggalPendek(r.letterDate)}
                  </td>
                  <td className="py-2 px-2">{r.direction === 'incoming' ? 'Masuk' : 'Keluar'}</td>
                  <td className="py-2 px-2">{r.subject}</td>
                  <td className="py-2 px-2">{r.unitName}</td>
                  <td className="py-2 px-2">{ARCHIVE_STATUS_LABELS[r.archiveStatus]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Signature Block */}
        <div className="pt-6 flex justify-end text-xs">
          <div className="w-64 text-center space-y-14">
            <div>
              <p>{formatTanggalIndonesia(new Date())}</p>
              <p>{settings?.defaultSignatoryTitle || 'Kepala Tata Usaha / Sekretaris'}</p>
            </div>
            <p className="font-semibold underline">
              {settings?.defaultSignatoryName || '( ____________________ )'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
