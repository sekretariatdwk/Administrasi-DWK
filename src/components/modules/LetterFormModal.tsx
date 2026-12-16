import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Upload,
  FileText,
  Sparkles,
  Hash,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import type {
  ArchiveRecord,
  ClassificationCode,
  ConfidentialityLevel,
  DeliveryStatus,
  FollowUpStatus,
  LetterPriority,
  LetterType,
  LifecycleStatus,
  NumberingFormat,
  Organization,
  OrganizationalUnit,
  SystemSettings,
  UserAccount,
} from '../../types/simarsip';
import {
  CONFIDENTIALITY_LABELS,
  DELIVERY_STATUS_LABELS,
  FOLLOWUP_LABELS,
  LIFECYCLE_LABELS,
  PRIORITY_LABELS,
} from '../../types/simarsip';
import { todayJakartaIso, canAccessConfidential, formatBytes } from '../../lib/utils';
import {
  deleteVaultFile,
  extractLetterWithAi,
  uploadVaultFile,
  type AiExtractedLetter,
  type UploadedVaultResult,
} from '../../lib/apiClient';
import {
  createArchiveRecord,
  issueAutomaticLetterNumber,
  saveArchiveDocumentMetadata,
  updateArchiveRecord,
} from '../../services/firestoreService';
import { useToast } from '../ToastContext';

interface QueuedFile {
  id: string;
  file: File;
  docRole: 'utama' | 'draf' | 'resmi_ttd' | 'pendukung';
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  uploaded?: UploadedVaultResult;
  error?: string;
}

interface LetterFormModalProps {
  open: boolean;
  onClose: () => void;
  initialDirection: 'incoming' | 'outgoing';
  editingRecord?: ArchiveRecord | null;
  user: UserAccount;
  settings: SystemSettings | null;
  organizations: Organization[];
  units: OrganizationalUnit[];
  letterTypes: LetterType[];
  classifications: ClassificationCode[];
  numberingFormats: NumberingFormat[];
  existingArchives: ArchiveRecord[];
  aiAvailable: boolean;
  onSaved: (recordId: string) => void;
}

export function LetterFormModal({
  open,
  onClose,
  initialDirection,
  editingRecord,
  user,
  settings,
  organizations,
  units,
  letterTypes,
  classifications,
  numberingFormats,
  existingArchives,
  aiAvailable,
  onSaved,
}: LetterFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(editingRecord);

  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);
  const activeTypes = useMemo(() => letterTypes.filter((t) => t.isActive), [letterTypes]);
  const activeClasses = useMemo(() => classifications.filter((c) => c.isActive), [classifications]);

  const [direction, setDirection] = useState<'incoming' | 'outgoing'>(initialDirection);
  const [agendaNumber, setAgendaNumber] = useState('');
  const [letterNumber, setLetterNumber] = useState('');
  const [letterDate, setLetterDate] = useState(todayJakartaIso());
  const [receivedOrSentDate, setReceivedOrSentDate] = useState(todayJakartaIso());
  const [subject, setSubject] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderInstitution, setSenderInstitution] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientInstitution, setRecipientInstitution] = useState('');
  const [signerName, setSignerName] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState('Kurir Internal');
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>('terkirim');

  const [letterTypeId, setLetterTypeId] = useState('');
  const [classificationCode, setClassificationCode] = useState('');
  const [unitId, setUnitId] = useState('');
  const [priority, setPriority] = useState<LetterPriority>('biasa');
  const [confidentiality, setConfidentiality] = useState<ConfidentialityLevel>('biasa');
  const [followUpStatus, setFollowUpStatus] = useState<FollowUpStatus>('belum');
  const [archiveStatus, setArchiveStatus] = useState<'belum_diarsipkan' | 'diarsipkan'>('diarsipkan');
  const [lifecycleStatus, setLifecycleStatus] = useState<LifecycleStatus>('aktif');
  const [physicalLocation, setPhysicalLocation] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [notes, setNotes] = useState('');
  const [ocrTextExcerpt, setOcrTextExcerpt] = useState('');

  const [showOptional, setShowOptional] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingNum, setGeneratingNum] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiPreview, setAiPreview] = useState<AiExtractedLetter | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingRecord) {
      setDirection(editingRecord.direction);
      setAgendaNumber(editingRecord.agendaNumber);
      setLetterNumber(editingRecord.letterNumber);
      setLetterDate(editingRecord.letterDate);
      setReceivedOrSentDate(editingRecord.receivedOrSentDate || editingRecord.letterDate);
      setSubject(editingRecord.subject);
      setSenderName(editingRecord.senderName || '');
      setSenderInstitution(editingRecord.senderInstitution || '');
      setRecipientName(editingRecord.recipientName || '');
      setRecipientInstitution(editingRecord.recipientInstitution || '');
      setSignerName(editingRecord.signerName || '');
      setDeliveryMethod(editingRecord.deliveryMethod || 'Kurir Internal');
      setDeliveryStatus(editingRecord.deliveryStatus || 'terkirim');
      setLetterTypeId(editingRecord.letterTypeId);
      setClassificationCode(editingRecord.classificationCode);
      setUnitId(editingRecord.unitId);
      setPriority(editingRecord.priority);
      setConfidentiality(editingRecord.confidentiality);
      setFollowUpStatus(editingRecord.followUpStatus);
      setArchiveStatus(editingRecord.archiveStatus);
      setLifecycleStatus(editingRecord.lifecycleStatus);
      setPhysicalLocation(editingRecord.physicalLocation || '');
      setTagsInput((editingRecord.tags || []).join(', '));
      setNotes(editingRecord.notes || '');
      setOcrTextExcerpt(editingRecord.ocrTextExcerpt || '');
      setShowOptional(true);
    } else {
      const today = todayJakartaIso();
      const year = today.slice(0, 4);
      const countSameDir = existingArchives.filter((a) => a.direction === initialDirection).length + 1;
      const prefix = initialDirection === 'incoming' ? 'AGD-M' : 'AGD-K';
      setDirection(initialDirection);
      setAgendaNumber(`${prefix}/${year}/${String(countSameDir).padStart(3, '0')}`);
      setLetterNumber('');
      setLetterDate(today);
      setReceivedOrSentDate(today);
      setSubject('');
      setSenderName('');
      setSenderInstitution('');
      setRecipientName('');
      setRecipientInstitution('');
      setSignerName(settings?.defaultSignatoryName || '');
      setDeliveryMethod('Kurir / Serah Terima');
      setDeliveryStatus(initialDirection === 'outgoing' ? 'terkirim' : 'diterima_tujuan');
      setLetterTypeId(activeTypes[0]?.id || '');
      setClassificationCode(activeClasses[0]?.code || '');
      setUnitId(user.unitId || activeUnits[0]?.id || '');
      setPriority('biasa');
      setConfidentiality('biasa');
      setFollowUpStatus(initialDirection === 'incoming' ? 'belum' : 'selesai');
      setArchiveStatus('diarsipkan');
      setLifecycleStatus('aktif');
      setPhysicalLocation('');
      setTagsInput('');
      setNotes('');
      setOcrTextExcerpt('');
      setShowOptional(false);
    }
    setQueuedFiles([]);
    setAiPreview(null);
  }, [
    open,
    editingRecord,
    initialDirection,
    activeTypes,
    activeClasses,
    activeUnits,
    user.unitId,
    settings?.defaultSignatoryName,
  ]);

  const duplicateLetterMatch = useMemo(() => {
    const num = letterNumber.trim().toLowerCase();
    if (!num) return null;
    return existingArchives.find(
      (a) =>
        a.id !== editingRecord?.id &&
        a.lifecycleStatus !== 'sampah' &&
        a.letterNumber.trim().toLowerCase() === num
    );
  }, [letterNumber, existingArchives, editingRecord?.id]);

  const handleGenerateNumber = async () => {
    const defaultFmt =
      numberingFormats.find((f) => f.isDefault && f.isActive) || numberingFormats[0];
    if (!defaultFmt) {
      showToast('Belum ada template penomoran surat yang aktif.', 'error');
      return;
    }
    const unit = units.find((u) => u.id === unitId);
    const lType = letterTypes.find((t) => t.id === letterTypeId);
    const org = organizations[0];
    const parsedDate = letterDate ? new Date(`${letterDate}T00:00:00`) : new Date();
    const year = parsedDate.getFullYear() || new Date().getFullYear();
    const month = parsedDate.getMonth() + 1 || 1;

    setGeneratingNum(true);
    try {
      const issued = await issueAutomaticLetterNumber({
        user,
        format: defaultFmt,
        orgCode: org?.code || settings?.institutionShortName || 'PP.DLWK',
        unitCode: unit?.code || 'SEK',
        unitId: unit?.id,
        typeCode: lType?.code || 'SRT',
        classCode: classificationCode || 'A-01',
        year,
        month,
        status: 'terbit',
        subject: subject || 'Pencatatan Surat Baru',
      });
      setLetterNumber(issued.letterNumber);
      showToast(`Nomor surat ${issued.letterNumber} berhasil diterbitkan.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menerbitkan nomor surat.', 'error');
    } finally {
      setGeneratingNum(false);
    }
  };

  const addFilesToQueue = (filesList: FileList | null) => {
    if (!filesList) return;
    const defaultRole: QueuedFile['docRole'] =
      queuedFiles.length === 0
        ? direction === 'outgoing'
          ? 'resmi_ttd'
          : 'utama'
        : 'pendukung';

    const items: QueuedFile[] = Array.from(filesList).map((file, idx) => ({
      id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      docRole: idx === 0 ? defaultRole : 'pendukung',
      progress: 0,
      status: 'pending',
    }));
    setQueuedFiles((prev) => [...prev, ...items]);
  };

  const handleRunAiExtract = async (file: File) => {
    const isConf = confidentiality === 'rahasia' || confidentiality === 'sangat_rahasia';
    if (isConf && !settings?.aiAllowConfidential) {
      showToast(
        'Kebijakan keamanan menonaktifkan pengiriman dokumen rahasia ke layanan AI.',
        'error'
      );
      return;
    }
    setAiLoading(true);
    try {
      const extracted = await extractLetterWithAi(file);
      setAiPreview(extracted);
      showToast('Ekstraksi AI selesai. Periksa hasil sebelum diterapkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ekstraksi AI gagal.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiPreview = () => {
    if (!aiPreview) return;
    if (aiPreview.letterNumber && !letterNumber) setLetterNumber(aiPreview.letterNumber);
    if (aiPreview.letterDate && /^\d{4}-\d{2}-\d{2}$/.test(aiPreview.letterDate)) {
      setLetterDate(aiPreview.letterDate);
    }
    if (aiPreview.subject) setSubject(aiPreview.subject);
    if (aiPreview.senderName) setSenderName(aiPreview.senderName);
    if (aiPreview.senderInstitution) setSenderInstitution(aiPreview.senderInstitution);
    if (aiPreview.recipientName) setRecipientName(aiPreview.recipientName);
    if (aiPreview.recipientInstitution) setRecipientInstitution(aiPreview.recipientInstitution);
    if (aiPreview.suggestedTags?.length) setTagsInput(aiPreview.suggestedTags.join(', '));
    if (aiPreview.summary && !notes) setNotes(aiPreview.summary);
    if (aiPreview.ocrTextExcerpt) setOcrTextExcerpt(aiPreview.ocrTextExcerpt);

    if (aiPreview.suggestedTypeName) {
      const matchedType = activeTypes.find((t) =>
        t.name.toLowerCase().includes(aiPreview.suggestedTypeName!.toLowerCase())
      );
      if (matchedType) setLetterTypeId(matchedType.id);
    }
    if (aiPreview.suggestedClassificationCode) {
      const matchedCls = activeClasses.find(
        (c) => c.code.toLowerCase() === aiPreview.suggestedClassificationCode!.toLowerCase()
      );
      if (matchedCls) setClassificationCode(matchedCls.code);
    }
    setAiPreview(null);
    showToast('Hasil ekstraksi diterapkan ke formulir.', 'info');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !letterNumber.trim() || !agendaNumber.trim() || !unitId || !letterTypeId) {
      showToast('Harap lengkapi seluruh kolom wajib (*).', 'error');
      return;
    }
    if (direction === 'outgoing' && duplicateLetterMatch) {
      showToast(
        `Nomor surat "${letterNumber}" sudah tercatat (${duplicateLetterMatch.subject}). Cegah duplikasi nomor surat keluar.`,
        'error'
      );
      return;
    }

    const selectedUnit = units.find((u) => u.id === unitId);
    const selectedType = letterTypes.find((t) => t.id === letterTypeId);
    const selectedClass = classifications.find((c) => c.code === classificationCode);
    const parsedDate = new Date(`${letterDate}T00:00:00`);
    const year = parsedDate.getFullYear() || new Date().getFullYear();
    const month = parsedDate.getMonth() + 1 || 1;
    const tags = tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    let retentionUntil: string | undefined;
    if (selectedClass) {
      const totalYears = (selectedClass.activeYears || 0) + (selectedClass.inactiveYears || 0);
      if (totalYears > 0) {
        retentionUntil = `${year + totalYears}-${String(month).padStart(2, '0')}-31`;
      }
    }

    setSaving(true);
    const uploadedRollbacks: UploadedVaultResult[] = [];

    try {
      // 1. Upload queued files to private vault
      const uploadedDocs: Array<{ item: QueuedFile; result: UploadedVaultResult }> = [];
      for (const qf of queuedFiles) {
        setQueuedFiles((prev) =>
          prev.map((x) => (x.id === qf.id ? { ...x, status: 'uploading', progress: 10 } : x))
        );
        const res = await uploadVaultFile(qf.file, (pct) => {
          setQueuedFiles((prev) =>
            prev.map((x) => (x.id === qf.id ? { ...x, progress: pct } : x))
          );
        });
        uploadedRollbacks.push(res);
        uploadedDocs.push({ item: qf, result: res });
        setQueuedFiles((prev) =>
          prev.map((x) =>
            x.id === qf.id ? { ...x, status: 'done', progress: 100, uploaded: res } : x
          )
        );
        if (res.duplicateMatch) {
          showToast(
            `Peringatan: File "${qf.file.name}" memiliki checksum identik dengan "${res.duplicateMatch.originalName}".`,
            'info'
          );
        }
      }

      // 2. Create or Update archive metadata
      let archiveId = editingRecord?.id || '';
      let targetArchiveRecord: ArchiveRecord | null = editingRecord || null;
      if (editingRecord) {
        await updateArchiveRecord(user, editingRecord, {
          direction,
          agendaNumber: agendaNumber.trim(),
          letterNumber: letterNumber.trim(),
          letterDate,
          receivedOrSentDate,
          senderName: senderName.trim() || undefined,
          senderInstitution: senderInstitution.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          recipientInstitution: recipientInstitution.trim() || undefined,
          signerName: signerName.trim() || undefined,
          deliveryMethod: deliveryMethod.trim() || undefined,
          deliveryStatus,
          subject: subject.trim(),
          letterTypeId,
          letterTypeName: selectedType?.name || 'Surat Lainnya',
          classificationCode,
          classificationName: selectedClass?.name || undefined,
          unitId,
          unitName: selectedUnit?.name || 'Sekretariat',
          year,
          month,
          priority,
          confidentiality,
          followUpStatus,
          archiveStatus,
          lifecycleStatus,
          retentionUntil,
          physicalLocation: physicalLocation.trim() || undefined,
          notes: notes.trim() || undefined,
          tags,
          ocrTextExcerpt: ocrTextExcerpt.trim() || undefined,
        });
      } else {
        const created = await createArchiveRecord(user, {
          direction,
          agendaNumber: agendaNumber.trim(),
          letterNumber: letterNumber.trim(),
          letterDate,
          receivedOrSentDate,
          senderName: senderName.trim() || undefined,
          senderInstitution: senderInstitution.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          recipientInstitution: recipientInstitution.trim() || undefined,
          signerName: signerName.trim() || undefined,
          deliveryMethod: deliveryMethod.trim() || undefined,
          deliveryStatus,
          subject: subject.trim(),
          letterTypeId,
          letterTypeName: selectedType?.name || 'Surat Lainnya',
          classificationCode,
          classificationName: selectedClass?.name || undefined,
          unitId,
          unitName: selectedUnit?.name || 'Sekretariat',
          year,
          month,
          priority,
          confidentiality,
          followUpStatus,
          archiveStatus,
          lifecycleStatus,
          retentionUntil,
          physicalLocation: physicalLocation.trim() || undefined,
          notes: notes.trim() || undefined,
          tags,
          isFavorite: false,
          ocrTextExcerpt: ocrTextExcerpt.trim() || undefined,
        });
        archiveId = created.id;
        targetArchiveRecord = created;
      }

      // 3. Link uploaded document records in Firestore
      const isRestricted = confidentiality === 'rahasia' || confidentiality === 'sangat_rahasia';
      let mainDocId = editingRecord?.mainDocumentId;
      let signedDocId = editingRecord?.signedDocumentId;
      let draftDocId = editingRecord?.draftDocumentId;

      for (const { item, result } of uploadedDocs) {
        const docRecord = await saveArchiveDocumentMetadata(user, {
          archiveId,
          fileId: result.fileId,
          accessKey: result.accessKey,
          originalName: result.originalName,
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
          sha256: result.sha256,
          docRole: item.docRole,
          version: 1,
          confidentiality,
          isRestrictedConfidential: isRestricted,
          unitId,
        });
        if (item.docRole === 'resmi_ttd') {
          signedDocId = docRecord.id;
          mainDocId = docRecord.id;
        } else if (item.docRole === 'draf') {
          draftDocId = docRecord.id;
          if (!mainDocId) mainDocId = docRecord.id;
        } else if (item.docRole === 'utama' || !mainDocId) {
          mainDocId = docRecord.id;
        }
      }

      if (uploadedDocs.length > 0 && archiveId && targetArchiveRecord) {
        await updateArchiveRecord(
          user,
          targetArchiveRecord,
          { mainDocumentId: mainDocId, signedDocumentId: signedDocId, draftDocumentId: draftDocId },
          'Menautkan dokumen digital ke arsip'
        );
      }

      showToast(
        isEdit ? 'Perubahan arsip berhasil disimpan.' : 'Surat & arsip baru berhasil dicatat.',
        'success'
      );
      onSaved(archiveId);
      onClose();
    } catch (err) {
      // Rollback any uploaded vault files to prevent orphans
      for (const up of uploadedRollbacks) {
        await deleteVaultFile(up.fileId, up.accessKey).catch(() => {});
      }
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan data surat.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const canUseAi = Boolean(settings?.aiEnabled && aiAvailable);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {isEdit
                ? 'Edit Metadata Surat & Arsip'
                : direction === 'incoming'
                ? 'Catat Surat Masuk & Arsipkan'
                : 'Catat Surat Keluar & Arsipkan'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kolom bertanda <span className="text-red-600 font-semibold">*</span> wajib diisi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          {/* Direction selector on create */}
          {!isEdit && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setDirection('incoming')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  direction === 'incoming'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Surat Masuk
              </button>
              <button
                type="button"
                onClick={() => setDirection('outgoing')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  direction === 'outgoing'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Surat Keluar
              </button>
            </div>
          )}

          {/* File Upload Dropzone + AI Extraction */}
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                addFilesToQueue(e.dataTransfer.files);
              }}
              className={`border border-dashed rounded-xl p-4 text-center transition-colors ${
                isDragging
                  ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30'
              }`}
            >
              <Upload className="w-5 h-5 mx-auto text-emerald-700 dark:text-emerald-400 mb-1.5" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Seret & lepas file ke sini, atau{' '}
                <label className="text-emerald-700 dark:text-emerald-400 underline cursor-pointer">
                  pilih dokumen
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => addFilesToQueue(e.target.files)}
                  />
                </label>
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Mendukung PDF, DOC, DOCX, XLS, XLSX, JPG, PNG (maks. 20 MB per file)
              </p>
            </div>

            {queuedFiles.length > 0 && (
              <div className="space-y-2">
                {queuedFiles.map((qf) => {
                  const isAiEligible =
                    canUseAi &&
                    ['application/pdf', 'image/jpeg', 'image/png'].includes(qf.file.type);
                  return (
                    <div
                      key={qf.id}
                      className="p-2.5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="text-xs font-medium truncate max-w-[200px]">
                            {qf.file.name}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatBytes(qf.file.size)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={qf.docRole}
                            onChange={(e) =>
                              setQueuedFiles((prev) =>
                                prev.map((x) =>
                                  x.id === qf.id
                                    ? {
                                        ...x,
                                        docRole: e.target.value as QueuedFile['docRole'],
                                      }
                                    : x
                                )
                              )
                            }
                            className="text-xs px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                          >
                            <option value="utama">Dokumen Utama</option>
                            {direction === 'outgoing' && (
                              <>
                                <option value="resmi_ttd">Resmi Ditandatangani</option>
                                <option value="draf">Draf Surat</option>
                              </>
                            )}
                            <option value="pendukung">Lampiran Pendukung</option>
                          </select>

                          {isAiEligible && (
                            <button
                              type="button"
                              disabled={aiLoading}
                              onClick={() => handleRunAiExtract(qf.file)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 rounded transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Sparkles className="w-3 h-3" />
                              {aiLoading ? 'Membaca...' : 'Ekstrak AI'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setQueuedFiles((prev) => prev.filter((x) => x.id !== qf.id))
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                            aria-label="Hapus file dari antrean"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {qf.status === 'uploading' && (
                        <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 transition-all"
                            style={{ width: `${qf.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* AI Extraction Verification Panel */}
            {aiPreview && (
              <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Hasil Pembacaan AI (Harap Verifikasi)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAiPreview(null)}
                      className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Abaikan
                    </button>
                    <button
                      type="button"
                      onClick={applyAiPreview}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Terapkan ke Formulir
                    </button>
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <p>
                    <strong>No. Surat:</strong> {aiPreview.letterNumber || '-'}
                  </p>
                  <p>
                    <strong>Tanggal:</strong> {aiPreview.letterDate || '-'}
                  </p>
                  <p className="sm:col-span-2">
                    <strong>Perihal:</strong> {aiPreview.subject || '-'}
                  </p>
                  <p>
                    <strong>Pengirim:</strong> {aiPreview.senderName || '-'}{' '}
                    {aiPreview.senderInstitution ? `(${aiPreview.senderInstitution})` : ''}
                  </p>
                  <p>
                    <strong>Saran Jenis / Klasifikasi:</strong> {aiPreview.suggestedTypeName || '-'}{' '}
                    / {aiPreview.suggestedClassificationCode || '-'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Core Required Fields */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nomor Agenda <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={agendaNumber}
                onChange={(e) => setAgendaNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nomor Surat <span className="text-red-600">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={letterNumber}
                  onChange={(e) => setLetterNumber(e.target.value)}
                  placeholder={
                    direction === 'outgoing'
                      ? 'Klik Buat Otomatis atau ketik manual'
                      : 'Nomor pada surat asli'
                  }
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                {direction === 'outgoing' && !isEdit && (
                  <button
                    type="button"
                    disabled={generatingNum}
                    onClick={handleGenerateNumber}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    title="Terbitkan nomor surat otomatis bebas duplikasi"
                  >
                    <Hash className="w-3.5 h-3.5" />
                    {generatingNum ? '...' : 'Otomatis'}
                  </button>
                )}
              </div>
              {duplicateLetterMatch && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  Nomor surat ini sudah ada pada: {duplicateLetterMatch.subject}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Perihal Surat <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Ringkasan pokok isi surat"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Surat <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                required
                value={letterDate}
                onChange={(e) => setLetterDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {direction === 'incoming' ? 'Tanggal Diterima' : 'Tanggal Pengiriman'}
              </label>
              <input
                type="date"
                value={receivedOrSentDate}
                onChange={(e) => setReceivedOrSentDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            {direction === 'incoming' ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Pengirim
                  </label>
                  <input
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Nama pejabat / pengirim"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Instansi Pengirim
                  </label>
                  <input
                    type="text"
                    value={senderInstitution}
                    onChange={(e) => setSenderInstitution(e.target.value)}
                    placeholder="Nama lembaga / dinas / organisasi"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Penerima
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Pejabat / pihak tujuan"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Instansi Tujuan
                  </label>
                  <input
                    type="text"
                    value={recipientInstitution}
                    onChange={(e) => setRecipientInstitution(e.target.value)}
                    placeholder="Lembaga / instansi tujuan"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jenis Surat <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={letterTypeId}
                onChange={(e) => setLetterTypeId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {activeTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kode Klasifikasi <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={classificationCode}
                onChange={(e) => setClassificationCode(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {direction === 'incoming' ? 'Unit Kerja Tujuan' : 'Unit Kerja Penerbit'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {activeUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tingkat Kerahasiaan
              </label>
              <select
                value={confidentiality}
                onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="biasa">{CONFIDENTIALITY_LABELS.biasa}</option>
                <option value="terbatas">{CONFIDENTIALITY_LABELS.terbatas}</option>
                {canAccessConfidential(user) && (
                  <>
                    <option value="rahasia">{CONFIDENTIALITY_LABELS.rahasia}</option>
                    <option value="sangat_rahasia">{CONFIDENTIALITY_LABELS.sangat_rahasia}</option>
                  </>
                )}
              </select>
            </div>
          </div>

          {/* Collapsible Optional Details */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => setShowOptional((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {showOptional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {showOptional ? 'Sembunyikan Informasi Tambahan' : 'Tampilkan Informasi Tambahan (Opsional)'}
            </button>

            {showOptional && (
              <div className="grid sm:grid-cols-2 gap-4 mt-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tingkat Kepentingan
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as LetterPriority)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    {Object.entries(PRIORITY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status Tindak Lanjut
                  </label>
                  <select
                    value={followUpStatus}
                    onChange={(e) => setFollowUpStatus(e.target.value as FollowUpStatus)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    {Object.entries(FOLLOWUP_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status Pengarsipan
                  </label>
                  <select
                    value={archiveStatus}
                    onChange={(e) =>
                      setArchiveStatus(e.target.value as 'belum_diarsipkan' | 'diarsipkan')
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="diarsipkan">Terarsip</option>
                    <option value="belum_diarsipkan">Belum Diarsipkan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Siklus Hidup Arsip
                  </label>
                  <select
                    value={lifecycleStatus}
                    onChange={(e) => setLifecycleStatus(e.target.value as LifecycleStatus)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    {Object.entries(LIFECYCLE_LABELS)
                      .filter(([k]) => k !== 'sampah')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </div>

                {direction === 'outgoing' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Pejabat Penandatangan
                      </label>
                      <input
                        type="text"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Metode & Status Pengiriman
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={deliveryMethod}
                          onChange={(e) => setDeliveryMethod(e.target.value)}
                          placeholder="Kurir / Pos / Email"
                          className="px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                        <select
                          value={deliveryStatus}
                          onChange={(e) => setDeliveryStatus(e.target.value as DeliveryStatus)}
                          className="px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {Object.entries(DELIVERY_STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Arsip Fisik
                  </label>
                  <input
                    type="text"
                    value={physicalLocation}
                    onChange={(e) => setPhysicalLocation(e.target.value)}
                    placeholder="Contoh: Lemari A · Rak 2 · Ordner 05"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tag & Kata Kunci (pisahkan dengan koma)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="Contoh: akreditasi, kurikulum, penting"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Catatan Tambahan
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Surat & Arsip'}
          </button>
        </div>
      </div>
    </div>
  );
}
