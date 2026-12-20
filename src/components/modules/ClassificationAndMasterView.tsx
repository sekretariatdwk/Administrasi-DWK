import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Plus, Edit3, Power, ShieldCheck, Clock, Archive, RefreshCw } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  LIFECYCLE_LABELS,
  type ArchiveRecord,
  type ClassificationCode,
  type LetterType,
  type LifecycleStatus,
  type Organization,
  type OrganizationalUnit,
  type UserAccount,
} from '../../types/simarsip';
import { canManageMasterData, generateDocId } from '../../lib/utils';
import {
  logAudit,
  syncOfficialPpdwkMasterData,
  updateArchiveRecord,
} from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface ClassificationAndMasterViewProps {
  mode: 'klasifikasi-arsip' | 'kode-klasifikasi' | 'jenis-surat' | 'data-lembaga-unit';
  user: UserAccount;
  archives: ArchiveRecord[];
  organizations: Organization[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  onOpenArchive: (archive: ArchiveRecord) => void;
  onRefresh: () => Promise<void>;
}

export function ClassificationAndMasterView({
  mode,
  user,
  archives,
  organizations,
  units,
  letterTypes,
  classifications,
  onOpenArchive,
  onRefresh,
}: ClassificationAndMasterViewProps) {
  const { showToast } = useToast();
  const canEdit = canManageMasterData(user.role);

  // Klasifikasi Arsip & Retensi state
  const [selectedClassCode, setSelectedClassCode] = useState<string>(
    classifications[0]?.code || ''
  );
  const [lifecycleTab, setLifecycleTab] = useState<'all' | LifecycleStatus>('all');

  // Master Jenis Surat state
  const [ltName, setLtName] = useState('');
  const [ltCode, setLtCode] = useState('');
  const [ltDesc, setLtDesc] = useState('');
  const [editingLt, setEditingLt] = useState<LetterType | null>(null);

  // Master Kode Klasifikasi state
  const [clsCode, setClsCode] = useState('');
  const [clsName, setClsName] = useState('');
  const [clsActiveY, setClsActiveY] = useState(3);
  const [clsInactiveY, setClsInactiveY] = useState(5);
  const [clsAction, setClsAction] = useState<'permanen' | 'musnah' | 'tinjau'>('tinjau');
  const [editingCls, setEditingCls] = useState<ClassificationCode | null>(null);

  // Master Unit Kerja state
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitLevel, setUnitLevel] = useState<OrganizationalUnit['level']>('bidang');
  const [unitParentId, setUnitParentId] = useState('');
  const [unitHead, setUnitHead] = useState('');
  const [unitWhatsapp, setUnitWhatsapp] = useState('');
  const [editingUnit, setEditingUnit] = useState<OrganizationalUnit | null>(null);
  const [syncingSatker, setSyncingSatker] = useState(false);

  // Master Organization state
  const [orgName, setOrgName] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [orgType, setOrgType] = useState<Organization['type']>('pondok_pesantren');
  const [orgHead, setOrgHead] = useState('');

  const [saving, setSaving] = useState(false);

  const classUsageCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of archives) {
      map.set(a.classificationCode, (map.get(a.classificationCode) || 0) + 1);
    }
    return map;
  }, [archives]);

  const typeUsageCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of archives) {
      map.set(a.letterTypeId, (map.get(a.letterTypeId) || 0) + 1);
    }
    return map;
  }, [archives]);

  const archivesInClass = useMemo(() => {
    return archives
      .filter((a) => a.lifecycleStatus !== 'sampah')
      .filter((a) => (selectedClassCode ? a.classificationCode === selectedClassCode : true))
      .filter((a) => (lifecycleTab === 'all' ? true : a.lifecycleStatus === lifecycleTab));
  }, [archives, selectedClassCode, lifecycleTab]);

  const handleTransitionLifecycle = async (arc: ArchiveRecord, nextStatus: LifecycleStatus) => {
    try {
      await updateArchiveRecord(
        user,
        arc,
        { lifecycleStatus: nextStatus },
        `Mengubah siklus retensi ${arc.letterNumber} menjadi ${LIFECYCLE_LABELS[nextStatus]}`
      );
      await onRefresh();
      showToast(`Status siklus arsip diperbarui menjadi ${LIFECYCLE_LABELS[nextStatus]}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui siklus arsip.', 'error');
    }
  };

  // Save Letter Type
  const handleSaveLetterType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ltName.trim() || !ltCode.trim()) return;
    setSaving(true);
    try {
      const id = editingLt?.id || generateDocId('lt');
      await setDoc(doc(db, 'letter_types', id), {
        id,
        code: ltCode.trim().toUpperCase(),
        name: ltName.trim(),
        description: ltDesc.trim() || '',
        isActive: editingLt ? editingLt.isActive : true,
        createdAt: editingLt?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        actor: user,
        action: editingLt ? 'EDIT_JENIS_SURAT' : 'TAMBAH_JENIS_SURAT',
        entityType: 'letter_types',
        entityId: id,
        summary: `${editingLt ? 'Memperbarui' : 'Menambah'} jenis surat ${ltName}`,
      });
      setLtName('');
      setLtCode('');
      setLtDesc('');
      setEditingLt(null);
      await onRefresh();
      showToast('Master jenis surat berhasil disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan jenis surat.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Save Classification Code
  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsCode.trim() || !clsName.trim()) return;
    setSaving(true);
    try {
      const id = editingCls?.id || generateDocId('cls');
      await setDoc(doc(db, 'classification_codes', id), {
        id,
        code: clsCode.trim().toUpperCase(),
        name: clsName.trim(),
        activeYears: Number(clsActiveY) || 0,
        inactiveYears: Number(clsInactiveY) || 0,
        finalAction: clsAction,
        isActive: editingCls ? editingCls.isActive : true,
        createdAt: editingCls?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        actor: user,
        action: editingCls ? 'EDIT_KLASIFIKASI' : 'TAMBAH_KLASIFIKASI',
        entityType: 'classification_codes',
        entityId: id,
        summary: `${editingCls ? 'Memperbarui' : 'Menambah'} kode klasifikasi ${clsCode}`,
      });
      setClsCode('');
      setClsName('');
      setEditingCls(null);
      await onRefresh();
      showToast('Kode klasifikasi dan jadwal retensi disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan klasifikasi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Save Unit Kerja
  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitCode.trim() || !unitName.trim()) return;
    const defaultOrgId = organizations[0]?.id || 'org_utama';
    setSaving(true);
    try {
      const id = editingUnit?.id || generateDocId('unit');
      const payload: Record<string, unknown> = {
        id,
        orgId: defaultOrgId,
        code: unitCode.trim(),
        name: unitName.trim(),
        level: unitLevel,
        headName: unitHead.trim() || '',
        whatsapp: unitWhatsapp.trim() || '',
        isActive: editingUnit ? editingUnit.isActive : true,
        createdAt: editingUnit?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (unitParentId) payload.parentId = unitParentId;
      await setDoc(doc(db, 'organizational_units', id), payload);
      await logAudit({
        actor: user,
        action: editingUnit ? 'EDIT_UNIT' : 'TAMBAH_UNIT',
        entityType: 'organizational_units',
        entityId: id,
        summary: `${editingUnit ? 'Memperbarui' : 'Menambah'} unit kerja ${unitName}${unitWhatsapp.trim() ? ` (WA: ${unitWhatsapp.trim()})` : ''}`,
      });
      setUnitCode('');
      setUnitName('');
      setUnitHead('');
      setUnitWhatsapp('');
      setUnitParentId('');
      setEditingUnit(null);
      await onRefresh();
      showToast('Unit kerja berhasil disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan unit kerja.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim() || !orgCode.trim()) return;
    setSaving(true);
    try {
      const id = generateDocId('org');
      await setDoc(doc(db, 'organizations', id), {
        id,
        code: orgCode.trim().toUpperCase(),
        name: orgName.trim(),
        type: orgType,
        headName: orgHead.trim() || '',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setOrgName('');
      setOrgCode('');
      setOrgHead('');
      await onRefresh();
      showToast('Lembaga induk baru ditambahkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah lembaga.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'klasifikasi-arsip') {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Klasifikasi Arsip & Jadwal Retensi
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kelompok arsip per kode klasifikasi beserta pengelolaan siklus aktif, inaktif,
            permanen, dan peninjauan retensi.
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
            <button
              type="button"
              onClick={() => setSelectedClassCode('')}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                selectedClassCode === ''
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              Semua Klasifikasi ({archives.filter((a) => a.lifecycleStatus !== 'sampah').length})
            </button>
            {classifications.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedClassCode(c.code)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-2 ${
                  selectedClassCode === c.code
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate">
                    <span className="font-mono">{c.code}</span> · {c.name}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Retensi: {c.activeYears} thn aktif + {c.inactiveYears} thn inaktif ({c.finalAction})
                  </p>
                </div>
                <span className="font-mono tabular-nums text-slate-400">
                  {classUsageCount.get(c.code) || 0}
                </span>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              {[
                { id: 'all', label: 'Semua Siklus' },
                { id: 'aktif', label: 'Aktif' },
                { id: 'inaktif', label: 'Inaktif' },
                { id: 'permanen', label: 'Permanen' },
                { id: 'peninjauan_retensi', label: 'Tinjau Retensi' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLifecycleTab(t.id as typeof lifecycleTab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    lifecycleTab === t.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {archivesInClass.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Belum ada arsip pada klasifikasi dan siklus ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {archivesInClass.map((arc) => (
                  <div
                    key={arc.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenArchive(arc)}
                      className="text-left min-w-0 cursor-pointer"
                    >
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 hover:text-emerald-700 truncate">
                        {arc.subject}
                      </p>
                      <p className="text-slate-500">
                        <span className="font-mono">{arc.letterNumber}</span> · {arc.unitName} ·{' '}
                        {LIFECYCLE_LABELS[arc.lifecycleStatus]}
                        {arc.retentionUntil ? ` · Retensi s/d ${arc.retentionUntil}` : ''}
                      </p>
                    </button>

                    {canEdit && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTransitionLifecycle(arc, 'inaktif')}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                          title="Tandai Inaktif"
                        >
                          <Clock className="w-3 h-3" /> Inaktif
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTransitionLifecycle(arc, 'peninjauan_retensi')}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                          title="Tinjau Retensi"
                        >
                          <Archive className="w-3 h-3" /> Tinjau
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTransitionLifecycle(arc, 'permanen')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded hover:bg-emerald-50 cursor-pointer"
                          title="Tetapkan Permanen"
                        >
                          <ShieldCheck className="w-3 h-3" /> Permanen
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'jenis-surat') {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-bold">Master Jenis Surat</h2>
          <p className="text-xs text-slate-500">
            Tambah, ubah, atau nonaktifkan jenis surat tanpa memengaruhi arsip yang sudah tercatat.
          </p>
        </div>

        {canEdit && (
          <form
            onSubmit={handleSaveLetterType}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid sm:grid-cols-4 gap-3 text-xs items-end"
          >
            <div>
              <label className="block font-medium mb-1">Kode *</label>
              <input
                type="text"
                required
                value={ltCode}
                onChange={(e) => setLtCode(e.target.value)}
                placeholder="UND"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Nama Jenis Surat *</label>
              <input
                type="text"
                required
                value={ltName}
                onChange={(e) => setLtName(e.target.value)}
                placeholder="Surat Undangan"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Keterangan</label>
              <input
                type="text"
                value={ltDesc}
                onChange={(e) => setLtDesc(e.target.value)}
                placeholder="Opsional"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingLt ? 'Simpan' : 'Tambah'}
              </button>
              {editingLt && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLt(null);
                    setLtCode('');
                    setLtName('');
                    setLtDesc('');
                  }}
                  className="px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
              <tr>
                <th className="py-2.5 px-4">Kode</th>
                <th className="py-2.5 px-3">Nama Jenis Surat</th>
                <th className="py-2.5 px-3">Digunakan</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {letterTypes.map((lt) => (
                <tr key={lt.id}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{lt.code}</td>
                  <td className="py-2.5 px-3 font-medium">{lt.name}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {typeUsageCount.get(lt.id) || 0} surat
                  </td>
                  <td className="py-2.5 px-3">
                    {lt.isActive ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">Aktif</span>
                    ) : (
                      <span className="text-slate-400">Nonaktif</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLt(lt);
                            setLtCode(lt.code);
                            setLtName(lt.name);
                            setLtDesc(lt.description || '');
                          }}
                          className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'letter_types', lt.id), {
                              isActive: !lt.isActive,
                              updatedAt: serverTimestamp(),
                            });
                            await onRefresh();
                          }}
                          className="text-slate-500 hover:text-amber-600 cursor-pointer"
                          title={lt.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        >
                          <Power className="w-3.5 h-3.5 inline" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'kode-klasifikasi') {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-bold">Master Kode Klasifikasi & Retensi</h2>
          <p className="text-xs text-slate-500">
            Kode klasifikasi yang telah digunakan arsip dilindungi dari penghapusan langsung dan
            hanya dapat dinonaktifkan.
          </p>
        </div>

        {canEdit && (
          <form
            onSubmit={handleSaveClass}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid sm:grid-cols-6 gap-3 text-xs items-end"
          >
            <div>
              <label className="block font-medium mb-1">Kode *</label>
              <input
                type="text"
                required
                value={clsCode}
                onChange={(e) => setClsCode(e.target.value)}
                placeholder="G-01"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Nama Klasifikasi *</label>
              <input
                type="text"
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="Sarana dan Prasarana"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Aktif (Thn)</label>
              <input
                type="number"
                min={0}
                value={clsActiveY}
                onChange={(e) => setClsActiveY(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Nasib Akhir</label>
              <select
                value={clsAction}
                onChange={(e) => setClsAction(e.target.value as typeof clsAction)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="tinjau">Tinjau</option>
                <option value="permanen">Permanen</option>
                <option value="musnah">Musnah (Persetujuan)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              {editingCls ? 'Simpan' : 'Tambah'}
            </button>
          </form>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
              <tr>
                <th className="py-2.5 px-4">Kode</th>
                <th className="py-2.5 px-3">Nama Klasifikasi</th>
                <th className="py-2.5 px-3">Retensi Aktif / Inaktif</th>
                <th className="py-2.5 px-3">Nasib Akhir</th>
                <th className="py-2.5 px-3">Dipakai</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {classifications.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{c.code}</td>
                  <td className="py-2.5 px-3 font-medium">{c.name}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {c.activeYears} thn / {c.inactiveYears} thn
                  </td>
                  <td className="py-2.5 px-3 capitalize">{c.finalAction}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {classUsageCount.get(c.code) || 0}
                  </td>
                  <td className="py-2.5 px-3">
                    {c.isActive ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                    ) : (
                      <span className="text-slate-400">Nonaktif</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCls(c);
                            setClsCode(c.code);
                            setClsName(c.name);
                            setClsActiveY(c.activeYears);
                            setClsInactiveY(c.inactiveYears);
                            setClsAction(c.finalAction);
                          }}
                          className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'classification_codes', c.id), {
                              isActive: !c.isActive,
                              updatedAt: serverTimestamp(),
                            });
                            await onRefresh();
                          }}
                          className="text-slate-500 hover:text-amber-600 cursor-pointer"
                        >
                          <Power className="w-3.5 h-3.5 inline" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // data-lembaga-unit
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold">Data Lembaga Induk & Hierarki Unit Kerja</h2>
        <p className="text-xs text-slate-500">
          Kelola struktur organisasi (Yayasan, Lembaga Induk, Biro, Bidang, Divisi, Unit Pendidikan).
        </p>
      </div>

      {/* Organizations */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
        <h3 className="text-sm font-semibold">Lembaga Induk / Yayasan</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          {organizations.map((org) => (
            <div
              key={org.id}
              className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1"
            >
              <div className="flex justify-between font-semibold text-sm">
                <span>{org.name}</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">{org.code}</span>
              </div>
              <p className="text-slate-500 capitalize">
                {org.type.replace('_', ' ')} · Pimpinan: {org.headName || '-'}
              </p>
            </div>
          ))}
        </div>

        {user.role === 'super_admin' && (
          <form onSubmit={handleAddOrg} className="grid sm:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="text"
              required
              value={orgCode}
              onChange={(e) => setOrgCode(e.target.value)}
              placeholder="Kode (mis. YYS)"
              className="px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Nama Lembaga / Yayasan"
              className="sm:col-span-2 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <select
              value={orgType}
              onChange={(e) => setOrgType(e.target.value as Organization['type'])}
              className="px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="pondok_pesantren">Pondok Pesantren</option>
              <option value="yayasan">Yayasan</option>
              <option value="lembaga_induk">Lembaga Induk</option>
              <option value="organisasi">Organisasi</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Tambah Lembaga
            </button>
          </form>
        )}
      </div>

      {/* Units */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">26 Satuan Kerja (Satker) Resmi PP DWK</h3>
            <p className="text-[11px] text-slate-500">
              Isi Nomor WhatsApp Resmi Satker agar pengajuan surat langsung menyiapkan/mengirim notifikasi ke penerima yang tepat.
            </p>
          </div>
          {user.role === 'super_admin' && (
            <button
              type="button"
              disabled={syncingSatker}
              onClick={async () => {
                setSyncingSatker(true);
                try {
                  const res = await syncOfficialPpdwkMasterData(user);
                  await onRefresh();
                  showToast(
                    `${res.satkerCount} Satker resmi Peraturan No. 02 Th. 2025 disinkronkan. Unit lama dinonaktifkan.`,
                    'success'
                  );
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : 'Gagal menyinkronkan data Satker.',
                    'error'
                  );
                } finally {
                  setSyncingSatker(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingSatker ? 'animate-spin' : ''}`} />
              {syncingSatker ? 'Menyinkronkan...' : 'Sinkronkan 26 Satker Resmi'}
            </button>
          )}
        </div>

        {canEdit && (
          <form onSubmit={handleSaveUnit} className="grid sm:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className="block font-medium mb-1">Kode *</label>
              <input
                type="text"
                required
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value)}
                placeholder="PP.DWK"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Nama Satker / Unit *</label>
              <input
                type="text"
                required
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="Pondok Pesantren (Kepala Pesantren)"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Nomor WA Resmi</label>
              <input
                type="text"
                value={unitWhatsapp}
                onChange={(e) => setUnitWhatsapp(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Tingkat</label>
              <select
                value={unitLevel}
                onChange={(e) => setUnitLevel(e.target.value as OrganizationalUnit['level'])}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="sekretariat">Sekretariat</option>
                <option value="biro">Biro</option>
                <option value="bidang">Bidang</option>
                <option value="divisi">Divisi</option>
                <option value="unit_pendidikan">Unit Pendidikan</option>
                <option value="lainnya">Lainnya</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                {editingUnit ? 'Simpan' : 'Tambah'}
              </button>
              {editingUnit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingUnit(null);
                    setUnitCode('');
                    setUnitName('');
                    setUnitHead('');
                    setUnitWhatsapp('');
                    setUnitParentId('');
                  }}
                  className="px-2.5 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 uppercase">
              <tr>
                <th className="py-2.5 px-4">Kode</th>
                <th className="py-2.5 px-3">Nama Satker / Unit Kerja</th>
                <th className="py-2.5 px-3">Nomor WA Resmi</th>
                <th className="py-2.5 px-3">Tingkat</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {units.map((u) => (
                <tr key={u.id} className={!u.isActive ? 'opacity-50' : ''}>
                  <td className="py-2.5 px-4 font-mono font-semibold whitespace-nowrap">{u.code}</td>
                  <td className="py-2.5 px-3 font-medium">{u.name}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {u.whatsapp || <span className="text-slate-400 italic font-sans">Belum diisi</span>}
                  </td>
                  <td className="py-2.5 px-3 capitalize whitespace-nowrap">{u.level.replace('_', ' ')}</td>
                  <td className="py-2.5 px-3">
                    {u.isActive ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                    ) : (
                      <span className="text-slate-400">Nonaktif</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUnit(u);
                            setUnitCode(u.code);
                            setUnitName(u.name);
                            setUnitLevel(u.level);
                            setUnitParentId(u.parentId || '');
                            setUnitHead(u.headName || '');
                            setUnitWhatsapp(u.whatsapp || '');
                          }}
                          className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                          title="Edit Satker & Nomor WA"
                        >
                          <Edit3 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'organizational_units', u.id), {
                              isActive: !u.isActive,
                              updatedAt: serverTimestamp(),
                            });
                            await onRefresh();
                          }}
                          className="text-slate-500 hover:text-amber-600 cursor-pointer"
                          title={u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        >
                          <Power className="w-3.5 h-3.5 inline" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
