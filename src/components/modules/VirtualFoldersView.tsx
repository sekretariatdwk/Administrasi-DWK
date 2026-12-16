import React, { useMemo, useState } from 'react';
import { Folder, FolderOpen, ChevronRight, FileText } from 'lucide-react';
import type { ArchiveRecord } from '../../types/simarsip';
import { formatTanggalPendek } from '../../lib/utils';

interface VirtualFoldersViewProps {
  archives: ArchiveRecord[];
  onOpenArchive: (archive: ArchiveRecord) => void;
}

export function VirtualFoldersView({ archives, onOpenArchive }: VirtualFoldersViewProps) {
  const active = useMemo(
    () => archives.filter((a) => a.lifecycleStatus !== 'sampah'),
    [archives]
  );

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  const [selectedDirection, setSelectedDirection] = useState<'incoming' | 'outgoing' | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(null);

  const years = useMemo(() => {
    const map = new Map<number, number>();
    for (const a of active) {
      map.set(a.year, (map.get(a.year) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0]);
  }, [active]);

  const effectiveYear = selectedYear ?? years[0]?.[0] ?? null;

  const unitsInYear = useMemo(() => {
    if (!effectiveYear) return [];
    const map = new Map<string, number>();
    for (const a of active.filter((x) => x.year === effectiveYear)) {
      map.set(a.unitName, (map.get(a.unitName) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [active, effectiveYear]);

  const directionsInUnit = useMemo(() => {
    if (!effectiveYear || !selectedUnit) return [];
    const base = active.filter((x) => x.year === effectiveYear && x.unitName === selectedUnit);
    return [
      {
        key: 'incoming' as const,
        label: 'Surat Masuk',
        count: base.filter((x) => x.direction === 'incoming').length,
      },
      {
        key: 'outgoing' as const,
        label: 'Surat Keluar',
        count: base.filter((x) => x.direction === 'outgoing').length,
      },
    ];
  }, [active, effectiveYear, selectedUnit]);

  const typesInDirection = useMemo(() => {
    if (!effectiveYear || !selectedUnit || !selectedDirection) return [];
    const map = new Map<string, number>();
    for (const a of active.filter(
      (x) =>
        x.year === effectiveYear &&
        x.unitName === selectedUnit &&
        x.direction === selectedDirection
    )) {
      map.set(a.letterTypeName, (map.get(a.letterTypeName) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [active, effectiveYear, selectedUnit, selectedDirection]);

  const matchingFiles = useMemo(() => {
    return active.filter((a) => {
      if (effectiveYear && a.year !== effectiveYear) return false;
      if (selectedUnit && a.unitName !== selectedUnit) return false;
      if (selectedDirection && a.direction !== selectedDirection) return false;
      if (selectedType && a.letterTypeName !== selectedType) return false;
      return Boolean(selectedUnit);
    });
  }, [active, effectiveYear, selectedUnit, selectedDirection, selectedType]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Folder Arsip Virtual Otomatis
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Struktur folder dibentuk otomatis dari metadata (Tahun → Unit Kerja → Surat Masuk/Keluar →
          Jenis Surat) tanpa menggandakan file.
        </p>
      </div>

      {/* Breadcrumb Path */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => {
            setSelectedUnit(null);
            setSelectedDirection(null);
            setSelectedType(null);
          }}
          className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
        >
          Arsip Pusat
        </button>
        {effectiveYear && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <button
              type="button"
              onClick={() => {
                setSelectedUnit(null);
                setSelectedDirection(null);
                setSelectedType(null);
              }}
              className="font-medium hover:underline cursor-pointer"
            >
              {effectiveYear}
            </button>
          </>
        )}
        {selectedUnit && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <button
              type="button"
              onClick={() => {
                setSelectedDirection(null);
                setSelectedType(null);
              }}
              className="font-medium hover:underline cursor-pointer"
            >
              {selectedUnit}
            </button>
          </>
        )}
        {selectedDirection && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <button
              type="button"
              onClick={() => setSelectedType(null)}
              className="font-medium hover:underline cursor-pointer"
            >
              {selectedDirection === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'}
            </button>
          </>
        )}
        {selectedType && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="font-semibold text-slate-900 dark:text-slate-100">{selectedType}</span>
          </>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-4">
        {/* Left Tree Column */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              1. Pilih Tahun
            </p>
            <div className="flex flex-wrap gap-1.5">
              {years.map(([y, count]) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => {
                    setSelectedYear(y);
                    setSelectedUnit(null);
                    setSelectedDirection(null);
                    setSelectedType(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-lg border cursor-pointer ${
                    effectiveYear === y
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {y} ({count})
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              2. Lembaga / Unit Kerja
            </p>
            {unitsInYear.map(([uName, count]) => (
              <div key={uName} className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUnit(uName);
                    setSelectedDirection(null);
                    setSelectedType(null);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                    selectedUnit === uName
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {selectedUnit === uName ? (
                      <FolderOpen className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <Folder className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="truncate">{uName}</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-400">{count}</span>
                </button>

                {selectedUnit === uName && (
                  <div className="pl-5 space-y-1">
                    {directionsInUnit.map((dir) => (
                      <div key={dir.key} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDirection(dir.key);
                            setSelectedType(null);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs cursor-pointer ${
                            selectedDirection === dir.key
                              ? 'bg-slate-100 dark:bg-slate-800 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <span>{dir.label}</span>
                          <span className="font-mono tabular-nums text-slate-400">{dir.count}</span>
                        </button>

                        {selectedDirection === dir.key && (
                          <div className="pl-4 space-y-0.5">
                            {typesInDirection.map(([tName, tCount]) => (
                              <button
                                key={tName}
                                type="button"
                                onClick={() => setSelectedType(tName)}
                                className={`w-full flex items-center justify-between px-2.5 py-1 rounded text-xs cursor-pointer ${
                                  selectedType === tName
                                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                <span className="truncate">{tName}</span>
                                <span className="font-mono tabular-nums">{tCount}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Right Content Column */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          {!selectedUnit ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Pilih folder unit kerja di sebelah kiri untuk menelusuri isi arsip.
            </div>
          ) : matchingFiles.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Tidak ada arsip pada folder ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {matchingFiles.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenArchive(item)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 px-2 -mx-2 rounded-lg cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.subject}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        <span className="font-mono">{item.letterNumber}</span> · {item.letterTypeName} ·{' '}
                        {item.archiveUid}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {formatTanggalPendek(item.letterDate)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
