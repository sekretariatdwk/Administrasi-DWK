import React, { useMemo } from 'react';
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
import {
  Inbox,
  Send,
  Archive,
  CalendarDays,
  AlertCircle,
  Clock,
  Upload,
  Search,
  Printer,
  HardDrive,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  PRIORITY_LABELS,
  type ArchiveRecord,
  type AuditLogEntry,
  type Disposition,
  type NavSectionId,
  type UserAccount,
} from '../../types/simarsip';
import { formatBytes, formatTanggalPendek, formatWaktuIndonesia, canCreateArchive } from '../../lib/utils';

interface DashboardViewProps {
  user: UserAccount;
  archives: ArchiveRecord[];
  dispositions: Disposition[];
  auditLogs: AuditLogEntry[];
  vaultStats: { fileCount: number; totalBytes: number; storageProvider: string } | null;
  onNavigate: (view: NavSectionId) => void;
  onOpenCreate: (direction: 'incoming' | 'outgoing') => void;
  onOpenSearch: () => void;
  onOpenArchive: (archive: ArchiveRecord) => void;
  onPrintRecap: () => void;
  onSeedDemo: () => void;
  onPurgeDemo: () => void;
  demoLoading: boolean;
}

const CHART_COLORS = ['#047857', '#0f172a', '#0284c7', '#d97706', '#64748b', '#059669'];

export function DashboardView({
  user,
  archives,
  dispositions,
  auditLogs,
  vaultStats,
  onNavigate,
  onOpenCreate,
  onOpenSearch,
  onOpenArchive,
  onPrintRecap,
  onSeedDemo,
  onPurgeDemo,
  demoLoading,
}: DashboardViewProps) {
  const activeArchives = useMemo(
    () => archives.filter((a) => a.lifecycleStatus !== 'sampah'),
    [archives]
  );

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const stats = useMemo(() => {
    const incoming = activeArchives.filter((a) => a.direction === 'incoming');
    const outgoing = activeArchives.filter((a) => a.direction === 'outgoing');
    const archived = activeArchives.filter((a) => a.archiveStatus === 'diarsipkan');
    const thisMonth = activeArchives.filter(
      (a) => a.year === currentYear && a.month === currentMonth
    );
    const unarchived = activeArchives.filter((a) => a.archiveStatus === 'belum_diarsipkan');
    const pendingFollowUp = activeArchives.filter((a) => a.followUpStatus !== 'selesai');
    const needsAttention = activeArchives.filter(
      (a) =>
        (a.priority === 'segera' || a.priority === 'sangat_segera') &&
        a.followUpStatus !== 'selesai'
    );
    return {
      incomingCount: incoming.length,
      outgoingCount: outgoing.length,
      archivedCount: archived.length,
      thisMonthCount: thisMonth.length,
      unarchivedCount: unarchived.length,
      pendingFollowUpCount: pendingFollowUp.length,
      needsAttentionCount: needsAttention.length,
      needsAttentionItems: needsAttention.slice(0, 5),
    };
  }, [activeArchives, currentYear, currentMonth]);

  const monthlyData = useMemo(() => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return months.map((label, idx) => {
      const m = idx + 1;
      const inCount = activeArchives.filter(
        (a) => a.year === currentYear && a.month === m && a.direction === 'incoming'
      ).length;
      const outCount = activeArchives.filter(
        (a) => a.year === currentYear && a.month === m && a.direction === 'outgoing'
      ).length;
      return { name: label, Masuk: inCount, Keluar: outCount };
    });
  }, [activeArchives, currentYear]);

  const byTypeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of activeArchives) {
      counts.set(a.letterTypeName, (counts.get(a.letterTypeName) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [activeArchives]);

  const byUnitData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of activeArchives) {
      counts.set(a.unitName, (counts.get(a.unitName) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, Jumlah]) => ({ name, Jumlah }))
      .sort((a, b) => b.Jumlah - a.Jumlah)
      .slice(0, 6);
  }, [activeArchives]);

  const demoCount = useMemo(
    () => archives.filter((a) => a.isDemoData).length,
    [archives]
  );

  const recentArchives = useMemo(() => activeArchives.slice(0, 6), [activeArchives]);
  const recentLogs = useMemo(() => auditLogs.slice(0, 6), [auditLogs]);

  const kpis = [
    {
      label: 'Total Surat Masuk',
      value: stats.incomingCount,
      icon: Inbox,
      target: 'surat-masuk' as NavSectionId,
      accent: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: 'Total Surat Keluar',
      value: stats.outgoingCount,
      icon: Send,
      target: 'surat-keluar' as NavSectionId,
      accent: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Dokumen Terarsip',
      value: stats.archivedCount,
      icon: Archive,
      target: 'semua-arsip' as NavSectionId,
      accent: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: 'Surat Bulan Ini',
      value: stats.thisMonthCount,
      icon: CalendarDays,
      target: 'register-surat' as NavSectionId,
      accent: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Belum Diarsipkan',
      value: stats.unarchivedCount,
      icon: Clock,
      target: 'semua-arsip' as NavSectionId,
      accent: stats.unarchivedCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Belum Ditindaklanjuti',
      value: stats.pendingFollowUpCount,
      icon: AlertCircle,
      target: 'disposisi-surat' as NavSectionId,
      accent: stats.pendingFollowUpCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Ringkasan Administrasi Persuratan
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Data aktual tersinkronisasi dari database lembaga · Disposisi aktif:{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              {dispositions.filter((d) => d.status !== 'selesai').length}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateArchive(user.role) && (
            <>
              <button
                type="button"
                onClick={() => onOpenCreate('incoming')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5" />
                Tambah Surat Masuk
              </button>
              <button
                type="button"
                onClick={() => onOpenCreate('outgoing')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Tambah Surat Keluar
              </button>
              <button
                type="button"
                onClick={() => onOpenCreate('incoming')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Unggah Arsip
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenSearch}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            Cari Surat
          </button>
          <button
            type="button"
            onClick={onPrintRecap}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Rekapitulasi
          </button>
        </div>
      </div>

      {/* Demo Data Notice / Controls */}
      {(archives.length === 0 || demoCount > 0) &&
        (user.role === 'super_admin' || user.role === 'admin_persuratan') && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {demoCount > 0
                  ? `Terdapat ${demoCount} Data Demonstrasi Aktif`
                  : 'Database Arsip Masih Kosong'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {demoCount > 0
                  ? 'Data demonstrasi ditandai label [DEMO] dan dapat dibersihkan sebelum penggunaan produksi.'
                  : 'Anda dapat langsung mencatat surat baru atau memuat data demonstrasi untuk menguji seluruh modul.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {archives.length === 0 && (
                <button
                  type="button"
                  disabled={demoLoading}
                  onClick={onSeedDemo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {demoLoading ? 'Memuat...' : 'Muat Data Demonstrasi'}
                </button>
              )}
              {demoCount > 0 && (
                <button
                  type="button"
                  disabled={demoLoading}
                  onClick={onPurgeDemo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {demoLoading ? 'Membersihkan...' : 'Hapus Data Demo'}
                </button>
              )}
            </div>
          </div>
        )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.target)}
              className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600/50 dark:hover:border-emerald-500/50 rounded-xl p-4 transition-colors cursor-pointer space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </span>
                <Icon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
              </div>
              <p className={`text-2xl font-bold tabular-nums ${kpi.accent}`}>{kpi.value}</p>
            </button>
          );
        })}
      </div>

      {/* Attention Alert + Storage Summary */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Surat Membutuhkan Perhatian ({stats.needsAttentionCount})
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('surat-masuk')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Lihat semua
            </button>
          </div>
          {stats.needsAttentionItems.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Tidak ada surat berprioritas Segera / Sangat Segera yang tertunda tindak lanjutnya.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.needsAttentionItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenArchive(item)}
                  className="w-full py-2.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.subject}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {item.letterNumber} · {PRIORITY_LABELS[item.priority]} · {item.unitName}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {formatTanggalPendek(item.letterDate)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Penyimpanan Dokumen Digital
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {vaultStats?.storageProvider || 'SIMARSIP Private Document Vault'}
              </p>
            </div>
            <HardDrive className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total File Terlampir</p>
              <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {vaultStats ? vaultStats.fileCount : 0}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Kapasitas Terpakai</p>
              <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {vaultStats ? formatBytes(vaultStats.totalBytes) : '0 B'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Statistik Persuratan Bulanan ({currentYear})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Perbandingan volume surat masuk dan surat keluar per bulan
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="Masuk" fill="#047857" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Keluar" fill="#1e293b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Berdasarkan Jenis Surat
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">6 jenis surat teratas</p>
          </div>
          {byTypeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Belum ada data surat.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byTypeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={42}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {byTypeData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Berdasarkan Unit Kerja
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Distribusi per unit</p>
          </div>
          {byUnitData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Belum ada data unit.
            </div>
          ) : (
            <div className="space-y-3 pt-2">
              {byUnitData.map((u, idx) => {
                const max = byUnitData[0]?.Jumlah || 1;
                const pct = Math.round((u.Jumlah / max) * 100);
                return (
                  <div key={u.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate text-slate-700 dark:text-slate-300 pr-2">
                        {u.name}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {u.Jumlah}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Archives & Recent Activities */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Arsip & Surat Terbaru
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('semua-arsip')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Semua Arsip
            </button>
          </div>
          {recentArchives.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              Belum ada arsip tercatat. Klik tombol Tambah Surat Masuk atau Tambah Surat Keluar di atas.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentArchives.map((arc) => (
                <button
                  key={arc.id}
                  type="button"
                  onClick={() => onOpenArchive(arc)}
                  className="w-full py-2.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {arc.subject}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {arc.direction === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'} ·{' '}
                      <span className="font-mono">{arc.letterNumber}</span> · {arc.unitName} ·{' '}
                      {ARCHIVE_STATUS_LABELS[arc.archiveStatus]}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {formatTanggalPendek(arc.letterDate)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Aktivitas Pengguna Terbaru
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('riwayat-aktivitas')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Riwayat Lengkap
            </button>
          </div>
          {recentLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              Belum ada aktivitas tercatat.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentLogs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                    {log.summary}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {log.actorName} · {formatWaktuIndonesia(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
