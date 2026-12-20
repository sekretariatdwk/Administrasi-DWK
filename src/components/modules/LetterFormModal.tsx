import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Loader2,
  PencilLine,
  MessageCircle,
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
  DEFAULT_INSTITUTION_NAME,
  DELIVERY_STATUS_LABELS,
  FOLLOWUP_LABELS,
  LIFECYCLE_LABELS,
  PRIORITY_LABELS,
} from '../../types/simarsip';
import {
  todayJakartaIso,
  canAccessConfidential,
  formatBytes,
  inferOfficialObjectCode,
  inferOfficialPerihalCode,
  getSopRuleHintForLetter,
} from '../../lib/utils';
import {
  deleteVaultFile,
  extractLetterWithAi,
  sendWhatsAppSubmissionNotifications,
  uploadVaultFile,
  type AiExtractedLetter,
  type UploadApiError,
  type UploadedVaultResult,
  type WaNotificationResponse,
} from '../../lib/apiClient';
import {
  createArchiveRecord,
  issueAutomaticLetterNumber,
  saveArchiveDocumentMetadata,
  submitLetterToSatker,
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
  onSubmittedWithWa?: (payload: {
    result: WaNotificationResponse;
    recipientLabel: string;
    senderLabel: string;
  }) => void;
}

function computeNextAgendaNumber(
  archives: ArchiveRecord[],
  dir: 'incoming' | 'outgoing',
  year: string
): string {
  const prefix = dir === 'incoming' ? 'AGD-M' : 'AGD-K';
  let maxSeq = 0;
  for (const a of archives) {
    if (a.direction !== dir) continue;
    const m = (a.agendaNumber || '').match(new RegExp(`^${prefix}/${year}/(\\d+)$`));
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  if (maxSeq === 0) {
    maxSeq = archives.filter((a) => a.direction === dir && String(a.year) === year).length;
  }
  return `${prefix}/${year}/${String(maxSeq + 1).padStart(3, '0')}`;
}

function cleanSubjectFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, '');
  const cleaned = base.replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Dokumen Surat';
}

function parseFilenameHeuristics(
  filename: string,
  activeTypes: LetterType[],
  activeClasses: ClassificationCode[]
): {
  subject: string;
  letterDate?: string;
  letterTypeId?: string;
  classificationCode?: string;
  priority?: LetterPriority;
  tags: string[];
} {
  const lower = filename.toLowerCase();
  const subject = cleanSubjectFromFilename(filename);

  let letterDate: string | undefined;
  const isoMatch = filename.match(/(20\d{2})[-_](0[1-9]|1[0-2])[-_](0[1-9]|[12]\d|3[01])/);
  const dmyMatch = filename.match(/(0[1-9]|[12]\d|3[01])[-_](0[1-9]|1[0-2])[-_](20\d{2})/);
  if (isoMatch) {
    letterDate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  } else if (dmyMatch) {
    letterDate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  }

  const typeKeywords: Array<{ kw: string[]; match: string }> = [
    { kw: ['undangan', 'und'], match: 'undangan' },
    { kw: ['edaran', 'se '], match: 'edaran' },
    { kw: ['keputusan', 'sk ', 'sk_', 'sk-'], match: 'keputusan' },
    { kw: ['permohonan', 'mohon'], match: 'permohonan' },
    { kw: ['pemberitahuan', 'maklumat', 'pengumuman'], match: 'pemberitahuan' },
    { kw: ['tugas', 'penugasan'], match: 'tugas' },
    { kw: ['keterangan', 'sket'], match: 'keterangan' },
    { kw: ['izin', 'ijin'], match: 'izin' },
    { kw: ['rekomendasi'], match: 'rekomendasi' },
    { kw: ['peminjaman', 'pinjam'], match: 'peminjaman' },
    { kw: ['pengantar'], match: 'pengantar' },
    { kw: ['perjanjian', 'mou', 'spk', 'kontrak'], match: 'perjanjian' },
    { kw: ['instruksi'], match: 'instruksi' },
    { kw: ['berita acara', 'ba_'], match: 'berita acara' },
    { kw: ['nota dinas', 'nota'], match: 'nota dinas' },
  ];
  let letterTypeId: string | undefined;
  for (const tk of typeKeywords) {
    if (tk.kw.some((k) => lower.includes(k))) {
      const found = activeTypes.find((t) => t.name.toLowerCase().includes(tk.match));
      if (found) {
        letterTypeId = found.id;
        break;
      }
    }
  }

  const classKeywords: Array<{ kw: string[]; codeHint: string }> = [
    { kw: ['kurikulum', 'madrasah', 'ujian', 'santri', 'pendidikan', 'akreditasi'], codeHint: 'B-01' },
    { kw: ['pegawai', 'pengurus', 'guru', 'ustadz', 'pengangkatan'], codeHint: 'C-01' },
    { kw: ['keuangan', 'anggaran', 'wakaf', 'aset', 'beasiswa', 'tagihan', 'spj'], codeHint: 'D-01' },
    { kw: ['humas', 'kerjasama', 'kerja sama', 'mou', 'audiensi'], codeHint: 'E-01' },
    { kw: ['legalitas', 'akta', 'sk ', 'keputusan', 'yayasan', 'notaris'], codeHint: 'F-01' },
  ];
  let classificationCode: string | undefined;
  for (const ck of classKeywords) {
    if (ck.kw.some((k) => lower.includes(k))) {
      const found = activeClasses.find(
        (c) => c.code.toUpperCase() === ck.codeHint || c.name.toLowerCase().includes(ck.kw[0])
      );
      if (found) {
        classificationCode = found.code;
        break;
      }
    }
  }

  let priority: LetterPriority | undefined;
  if (lower.includes('sangat segera') || lower.includes('urgent')) {
    priority = 'sangat_segera';
  } else if (lower.includes('segera') || lower.includes('mendesak')) {
    priority = 'segera';
  } else if (lower.includes('penting')) {
    priority = 'penting';
  }

  const tags = subject
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w))
    .slice(0, 4);

  return { subject, letterDate, letterTypeId, classificationCode, priority, tags };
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
  onSubmittedWithWa,
}: LetterFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(editingRecord);
  const autoExtractSeq = useRef(0);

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
  const [objectCode, setObjectCode] = useState<'A' | 'B'>('A');
  const [perihalCode, setPerihalCode] = useState<'01' | '02' | '03'>('03');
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

  const [showManualForm, setShowManualForm] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingNum, setGeneratingNum] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [autoFillStatus, setAutoFillStatus] = useState<
    'idle' | 'analyzing' | 'ai_done' | 'filename_only' | 'ai_error'
  >('idle');
  const [autoFillMessage, setAutoFillMessage] = useState('');

  // Optional direct submission to Satker + WA notification on create
  const [submitNow, setSubmitNow] = useState(false);
  const [submitTargetUnitId, setSubmitTargetUnitId] = useState('');
  const [submitPurpose, setSubmitPurpose] = useState('');
  const [submitRecipientName, setSubmitRecipientName] = useState('');
  const [submitRecipientWa, setSubmitRecipientWa] = useState('');
  const [submitSenderName, setSubmitSenderName] = useState(user.displayName || '');
  const [submitSenderWa, setSubmitSenderWa] = useState(user.phone || '');
  const [uploadErrorState, setUploadErrorState] = useState<{
    message: string;
    backendMissing: boolean;
  } | null>(null);

  const canUseAi = Boolean(settings?.aiEnabled && aiAvailable);

  useEffect(() => {
    if (!open) return;
    autoExtractSeq.current += 1;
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
      setShowManualForm(true);
      setShowOptional(true);
    } else {
      const today = todayJakartaIso();
      const year = today.slice(0, 4);
      setDirection(initialDirection);
      setAgendaNumber(computeNextAgendaNumber(existingArchives, initialDirection, year));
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
      setObjectCode('A');
      setPerihalCode('03');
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
      setShowManualForm(false);
      setShowOptional(false);
    }
    setQueuedFiles([]);
    setAutoFillStatus('idle');
    setAutoFillMessage('');
    setAiLoading(false);
    setSubmitNow(false);
    const ppDwk =
      activeUnits.find((u) => u.id === 'unit_pp_dwk' || u.code.toUpperCase() === 'PP.DWK') ||
      activeUnits[0];
    const senderUnitObj = units.find((u) => u.id === user.unitId);
    setSubmitTargetUnitId(ppDwk?.id || '');
    setSubmitRecipientName(ppDwk?.headName || (ppDwk ? `Kepala ${ppDwk.name}` : ''));
    setSubmitRecipientWa(ppDwk?.whatsapp || '');
    setSubmitSenderName(user.displayName || senderUnitObj?.headName || '');
    setSubmitSenderWa(user.phone || senderUnitObj?.whatsapp || '');
    setSubmitPurpose('');
    setUploadErrorState(null);
    // Reset only when modal opens or switches record/direction to avoid wiping state mid-upload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingRecord?.id, initialDirection]);

  const handleSwitchDirection = (nextDir: 'incoming' | 'outgoing') => {
    setDirection(nextDir);
    if (!isEdit) {
      const year = (letterDate || todayJakartaIso()).slice(0, 4);
      setAgendaNumber(computeNextAgendaNumber(existingArchives, nextDir, year));
      setDeliveryStatus(nextDir === 'outgoing' ? 'terkirim' : 'diterima_tujuan');
      setFollowUpStatus(nextDir === 'incoming' ? 'belum' : 'selesai');
    }
  };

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

  const applyExtractedMetadata = (extracted: AiExtractedLetter) => {
    const nextDir: 'incoming' | 'outgoing' =
      extracted.direction === 'incoming' || extracted.direction === 'outgoing'
        ? extracted.direction
        : direction;

    if (!isEdit && (extracted.direction === 'incoming' || extracted.direction === 'outgoing')) {
      setDirection(nextDir);
      const nextYear = (
        extracted.letterDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.letterDate)
          ? extracted.letterDate
          : letterDate || todayJakartaIso()
      ).slice(0, 4);
      setAgendaNumber(computeNextAgendaNumber(existingArchives, nextDir, nextYear));
      setDeliveryStatus(nextDir === 'outgoing' ? 'terkirim' : 'diterima_tujuan');
      setFollowUpStatus(nextDir === 'incoming' ? 'belum' : 'selesai');
    }

    if (extracted.letterNumber?.trim()) setLetterNumber(extracted.letterNumber.trim());
    if (extracted.letterDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.letterDate)) {
      setLetterDate(extracted.letterDate);
    }
    if (extracted.subject?.trim()) setSubject(extracted.subject.trim());
    if (extracted.senderName?.trim()) setSenderName(extracted.senderName.trim());
    if (extracted.senderInstitution?.trim()) {
      setSenderInstitution(extracted.senderInstitution.trim());
    }
    if (extracted.recipientName?.trim()) setRecipientName(extracted.recipientName.trim());
    if (extracted.recipientInstitution?.trim()) {
      setRecipientInstitution(extracted.recipientInstitution.trim());
    }
    if (extracted.signerName?.trim()) setSignerName(extracted.signerName.trim());
    if (extracted.suggestedTags?.length) setTagsInput(extracted.suggestedTags.join(', '));
    if (extracted.summary?.trim()) setNotes(extracted.summary.trim());
    if (extracted.ocrTextExcerpt?.trim()) setOcrTextExcerpt(extracted.ocrTextExcerpt.trim());

    if (extracted.suggestedTypeName?.trim()) {
      const target = extracted.suggestedTypeName.toLowerCase();
      const matchedType = activeTypes.find(
        (t) => t.name.toLowerCase().includes(target) || target.includes(t.name.toLowerCase())
      );
      if (matchedType) {
        setLetterTypeId(matchedType.id);
        setPerihalCode(inferOfficialPerihalCode(matchedType.name, extracted.subject || ''));
      }
    } else if (extracted.subject?.trim()) {
      setPerihalCode(inferOfficialPerihalCode('', extracted.subject));
    }
    const partyHint =
      nextDir === 'incoming'
        ? extracted.senderInstitution || extracted.senderName || ''
        : extracted.recipientInstitution || extracted.recipientName || '';
    if (partyHint) {
      setObjectCode(inferOfficialObjectCode(partyHint, extracted.subject || ''));
    }
    if (extracted.suggestedClassificationCode?.trim()) {
      const targetCode = extracted.suggestedClassificationCode.toLowerCase();
      const matchedCls = activeClasses.find(
        (c) => c.code.toLowerCase() === targetCode || targetCode.includes(c.code.toLowerCase())
      );
      if (matchedCls) setClassificationCode(matchedCls.code);
    }
    if (extracted.suggestedUnitCode?.trim()) {
      const targetUnit = extracted.suggestedUnitCode.toLowerCase();
      const matchedUnit = activeUnits.find(
        (u) => u.code.toLowerCase() === targetUnit || u.name.toLowerCase().includes(targetUnit)
      );
      if (matchedUnit) setUnitId(matchedUnit.id);
    }
    if (
      extracted.suggestedPriority &&
      ['biasa', 'penting', 'segera', 'sangat_segera'].includes(extracted.suggestedPriority)
    ) {
      setPriority(extracted.suggestedPriority);
    }
  };

  const handleRunAiExtract = async (file: File, automatic = false) => {
    const isConf = confidentiality === 'rahasia' || confidentiality === 'sangat_rahasia';
    if (isConf && !settings?.aiAllowConfidential) {
      if (!automatic) {
        showToast(
          'Kebijakan keamanan menonaktifkan pengiriman dokumen rahasia ke layanan AI.',
          'error'
        );
      }
      setAutoFillStatus('filename_only');
      setAutoFillMessage(
        'Dokumen ditandai rahasia. Metadata diisi otomatis dari nama file & nomor sistem.'
      );
      return;
    }

    const seq = ++autoExtractSeq.current;
    setAiLoading(true);
    setAutoFillStatus('analyzing');
    setAutoFillMessage(
      'Membaca isi dokumen & mengisi nomor surat, perihal, pengirim/tujuan secara otomatis...'
    );

    try {
      const extracted = await extractLetterWithAi(file, {
        institutionName: settings?.institutionName || DEFAULT_INSTITUTION_NAME,
        availableTypes: activeTypes.map((t) => t.name).join(', '),
        availableClasses: activeClasses.map((c) => `${c.code}: ${c.name}`).join(', '),
        availableUnits: activeUnits.map((u) => `${u.code}: ${u.name}`).join(', '),
      });
      if (seq !== autoExtractSeq.current) return;
      applyExtractedMetadata(extracted);
      setAutoFillStatus('ai_done');
      setAutoFillMessage(
        'Seluruh bagian penting surat berhasil dideteksi dan diisi otomatis oleh sistem.'
      );
      showToast('Data surat berhasil diekstrak & diisi otomatis.', 'success');
    } catch (err) {
      if (seq !== autoExtractSeq.current) return;
      const msg = err instanceof Error ? err.message : 'Ekstraksi AI gagal.';
      setAutoFillStatus('ai_error');
      setAutoFillMessage(
        `Pembacaan isi otomatis tidak tersedia (${msg}). Metadata dasar diisi otomatis dari nama file dan nomor sistem.`
      );
      if (!automatic) showToast(msg, 'error');
    } finally {
      if (seq === autoExtractSeq.current) {
        setAiLoading(false);
      }
    }
  };

  const addFilesToQueue = (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    const arr = Array.from(filesList);
    const isFirstUpload = queuedFiles.length === 0;
    const defaultRole: QueuedFile['docRole'] = isFirstUpload
      ? direction === 'outgoing'
        ? 'resmi_ttd'
        : 'utama'
      : 'pendukung';

    const items: QueuedFile[] = arr.map((file, idx) => ({
      id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      docRole: idx === 0 ? defaultRole : 'pendukung',
      progress: 0,
      status: 'pending',
    }));
    setQueuedFiles((prev) => [...prev, ...items]);

    // Immediately auto-fill baseline metadata from first file so zero manual typing is required
    if (!isEdit && isFirstUpload && arr[0]) {
      const firstFile = arr[0];
      const guessed = parseFilenameHeuristics(firstFile.name, activeTypes, activeClasses);
      if (!subject.trim()) setSubject(guessed.subject);
      if (guessed.letterDate) setLetterDate(guessed.letterDate);
      if (guessed.letterTypeId) setLetterTypeId(guessed.letterTypeId);
      if (guessed.classificationCode) setClassificationCode(guessed.classificationCode);
      if (guessed.priority) setPriority(guessed.priority);
      if (!tagsInput.trim() && guessed.tags.length > 0) setTagsInput(guessed.tags.join(', '));

      const isAiEligible =
        canUseAi &&
        (['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(firstFile.type) ||
          /\.(pdf|jpe?g|png)$/i.test(firstFile.name));

      if (isAiEligible) {
        void handleRunAiExtract(firstFile, true);
      } else {
        setAutoFillStatus('filename_only');
        setAutoFillMessage(
          canUseAi
            ? 'Perihal, tanggal, jenis, dan nomor agenda diisi otomatis dari nama file. Untuk pembacaan isi otomatis penuh, gunakan PDF/JPG/PNG.'
            : 'Perihal, tanggal, jenis, dan nomor agenda diisi otomatis oleh sistem dari nama file. Nomor surat akan dibuat otomatis saat disimpan jika belum diisi.'
        );
      }
    }
  };

  const handleGenerateNumber = async () => {
    const defaultFmt =
      numberingFormats.find((f) => f.isDefault && f.isActive) || numberingFormats[0];
    if (!defaultFmt) {
      showToast('Belum ada template penomoran surat yang aktif.', 'error');
      return;
    }
    const unit = units.find((u) => u.id === unitId) || activeUnits[0];
    const lType = letterTypes.find((t) => t.id === letterTypeId) || activeTypes[0];
    const org = organizations[0];
    const parsedDate = letterDate ? new Date(`${letterDate}T00:00:00`) : new Date();
    const year = parsedDate.getFullYear() || new Date().getFullYear();
    const month = parsedDate.getMonth() + 1 || 1;

    setGeneratingNum(true);
    try {
      const issued = await issueAutomaticLetterNumber({
        user,
        format: defaultFmt,
        orgCode: org?.code || 'PP.DWK',
        unitCode: unit?.code || 'PP.DWK',
        unitId: unit?.id,
        typeCode: lType?.code || 'SRT',
        classCode: classificationCode || activeClasses[0]?.code || 'A-01',
        objectCode,
        perihalCode,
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

  const executeSubmit = async (skipQueuedFiles = false) => {
    const filesToUpload = skipQueuedFiles ? [] : queuedFiles;
    if (!isEdit && filesToUpload.length === 0 && !subject.trim() && !skipQueuedFiles) {
      showToast('Unggah minimal 1 dokumen surat atau isi perihal secara manual.', 'error');
      return;
    }

    const selectedUnit = units.find((u) => u.id === unitId) || activeUnits[0];
    const selectedType = letterTypes.find((t) => t.id === letterTypeId) || activeTypes[0];
    const selectedClass =
      classifications.find((c) => c.code === classificationCode) || activeClasses[0];

    if (!selectedUnit || !selectedType) {
      showToast('Data master Unit Kerja atau Jenis Surat belum tersedia.', 'error');
      return;
    }

    const finalLetterDate = letterDate || todayJakartaIso();
    const parsedDate = new Date(`${finalLetterDate}T00:00:00`);
    const year = parsedDate.getFullYear() || new Date().getFullYear();
    const month = parsedDate.getMonth() + 1 || 1;
    const yearStr = String(year);

    const finalAgendaNumber =
      agendaNumber.trim() || computeNextAgendaNumber(existingArchives, direction, yearStr);
    const finalSubject =
      subject.trim() ||
      (queuedFiles[0] ? cleanSubjectFromFilename(queuedFiles[0].file.name) : 'Dokumen Surat');

    if (direction === 'outgoing' && letterNumber.trim() && duplicateLetterMatch) {
      showToast(
        `Nomor surat "${letterNumber}" sudah tercatat (${duplicateLetterMatch.subject}).`,
        'error'
      );
      return;
    }

    setSaving(true);
    setUploadErrorState(null);
    const uploadedRollbacks: UploadedVaultResult[] = [];

    try {
      // 1. Upload queued files FIRST so failed uploads never burn automatic letter sequence numbers
      const uploadedDocs: Array<{ item: QueuedFile; result: UploadedVaultResult }> = [];
      for (const qf of filesToUpload) {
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

      // 2. Auto-resolve letter number after upload succeeds
      let finalLetterNumber = letterNumber.trim();
      if (!finalLetterNumber) {
        if (direction === 'outgoing' && numberingFormats.length > 0) {
          const defaultFmt =
            numberingFormats.find((f) => f.isDefault && f.isActive) || numberingFormats[0];
          const org = organizations[0];
          const issued = await issueAutomaticLetterNumber({
            user,
            format: defaultFmt,
            orgCode: org?.code || 'PP.DWK',
            unitCode: selectedUnit.code || 'PP.DWK',
            unitId: selectedUnit.id,
            typeCode: selectedType.code || 'SRT',
            classCode: selectedClass?.code || 'A-01',
            objectCode: inferOfficialObjectCode(
              recipientInstitution || recipientName || '',
              finalSubject
            ),
            perihalCode: inferOfficialPerihalCode(selectedType.name, finalSubject),
            year,
            month,
            status: 'terbit',
            subject: finalSubject,
          });
          finalLetterNumber = issued.letterNumber;
        } else {
          finalLetterNumber = `ARSIP/${finalAgendaNumber}`;
        }
      }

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

      // 2. Create or Update archive metadata
      let archiveId = editingRecord?.id || '';
      let targetArchiveRecord: ArchiveRecord | null = editingRecord || null;
      if (editingRecord) {
        await updateArchiveRecord(user, editingRecord, {
          direction,
          agendaNumber: finalAgendaNumber,
          letterNumber: finalLetterNumber,
          letterDate: finalLetterDate,
          receivedOrSentDate: receivedOrSentDate || finalLetterDate,
          senderName: senderName.trim() || undefined,
          senderInstitution: senderInstitution.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          recipientInstitution: recipientInstitution.trim() || undefined,
          signerName: signerName.trim() || undefined,
          deliveryMethod: deliveryMethod.trim() || undefined,
          deliveryStatus,
          subject: finalSubject,
          letterTypeId: selectedType.id,
          letterTypeName: selectedType.name,
          classificationCode: selectedClass?.code || classificationCode || 'A-01',
          classificationName: selectedClass?.name || undefined,
          unitId: selectedUnit.id,
          unitName: selectedUnit.name,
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
          agendaNumber: finalAgendaNumber,
          letterNumber: finalLetterNumber,
          letterDate: finalLetterDate,
          receivedOrSentDate: receivedOrSentDate || finalLetterDate,
          senderName: senderName.trim() || undefined,
          senderInstitution: senderInstitution.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          recipientInstitution: recipientInstitution.trim() || undefined,
          signerName: signerName.trim() || undefined,
          deliveryMethod: deliveryMethod.trim() || undefined,
          deliveryStatus,
          subject: finalSubject,
          letterTypeId: selectedType.id,
          letterTypeName: selectedType.name,
          classificationCode: selectedClass?.code || classificationCode || 'A-01',
          classificationName: selectedClass?.name || undefined,
          unitId: selectedUnit.id,
          unitName: selectedUnit.name,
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
          unitId: selectedUnit.id,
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

      // 4. Optional direct submission to target Satker + WA notifications
      if (!isEdit && submitNow && targetArchiveRecord && submitTargetUnitId) {
        const targetUnitObj = activeUnits.find((u) => u.id === submitTargetUnitId);
        if (targetUnitObj) {
          const finalPurpose =
            submitPurpose.trim() || `Pengajuan surat: ${finalSubject}`;
          const senderUnitObj = units.find((u) => u.id === user.unitId);
          const senderUnitLabel = senderUnitObj
            ? `${senderUnitObj.name} (${senderUnitObj.code})`
            : user.unitName || 'Internal PP DWK';
          const recipientNameFinal =
            submitRecipientName.trim() ||
            targetUnitObj.headName ||
            `Kepala ${targetUnitObj.name}`;
          const senderNameFinal =
            submitSenderName.trim() || user.displayName || senderUnitObj?.headName || 'Pengirim';
          const recipientUnitLabel = `${targetUnitObj.name} (${targetUnitObj.code})`;

          await submitLetterToSatker({
            sender: user,
            archive: targetArchiveRecord,
            targetUnit: targetUnitObj,
            purpose: finalPurpose,
            senderName: senderNameFinal,
            recipientName: recipientNameFinal,
          });
          const archiveLink = `${window.location.origin}/?archive=${encodeURIComponent(archiveId)}`;

          const waResult = await sendWhatsAppSubmissionNotifications({
            institutionName: settings?.institutionName,
            letterNumber: finalLetterNumber,
            subject: finalSubject,
            purpose: finalPurpose,
            senderName: senderNameFinal,
            senderUnit: senderUnitLabel,
            senderPhone: submitSenderWa.trim() || senderUnitObj?.whatsapp || '',
            recipientName: recipientNameFinal,
            recipientUnit: recipientUnitLabel,
            recipientPhone: submitRecipientWa.trim() || targetUnitObj.whatsapp || '',
            priority: PRIORITY_LABELS[priority] || 'Biasa',
            archiveLink,
          }).catch(() => null);

          if (waResult && onSubmittedWithWa) {
            onSubmittedWithWa({
              result: waResult,
              recipientLabel: `${recipientNameFinal} · ${recipientUnitLabel}`,
              senderLabel: `${senderNameFinal} · ${senderUnitLabel}`,
            });
          }
        }
      }

      showToast(
        isEdit
          ? 'Perubahan arsip berhasil disimpan.'
          : submitNow
          ? `Arsip tersimpan & diajukan (${finalLetterNumber}).`
          : `Arsip tersimpan otomatis (${finalLetterNumber}).`,
        'success'
      );
      onSaved(archiveId);
      onClose();
    } catch (err) {
      for (const up of uploadedRollbacks) {
        await deleteVaultFile(up.fileId, up.accessKey).catch(() => {});
      }
      const uploadErr = err as UploadApiError;
      const message =
        uploadErr instanceof Error ? uploadErr.message : 'Gagal menyimpan data surat.';
      if (
        uploadErr?.code === 'UPLOAD_BACKEND_MISSING' ||
        uploadErr?.code === 'PAYLOAD_TOO_LARGE' ||
        uploadErr?.code === 'INVALID_RESPONSE'
      ) {
        setUploadErrorState({
          message,
          backendMissing: uploadErr.code === 'UPLOAD_BACKEND_MISSING',
        });
      }
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSubmit(false);
  };

  if (!open) return null;

  const selectedUnitObj = activeUnits.find((u) => u.id === unitId) || activeUnits[0];
  const selectedTypeObj = activeTypes.find((t) => t.id === letterTypeId) || activeTypes[0];
  const selectedClassObj = activeClasses.find((c) => c.code === classificationCode) || activeClasses[0];
  const partyLabel = direction === 'incoming' ? 'Pengirim' : 'Tujuan / Penerima';
  const partyValue =
    direction === 'incoming'
      ? [senderName, senderInstitution].filter(Boolean).join(' · ')
      : [recipientName, recipientInstitution].filter(Boolean).join(' · ');
  const activeSopHints = getSopRuleHintForLetter(
    selectedTypeObj?.name || '',
    subject || '',
    direction,
    objectCode
  );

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
                ? 'Unggah Surat Masuk & Arsipkan'
                : 'Unggah Surat Keluar & Arsipkan'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEdit
                ? 'Perbarui detail surat dan arsip yang tersimpan.'
                : 'Cukup unggah file surat — nomor agenda, nomor surat, perihal, pengirim/tujuan, dan klasifikasi diisi otomatis oleh sistem.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          {/* Direction selector on create */}
          {!isEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => handleSwitchDirection('incoming')}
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
                  onClick={() => handleSwitchDirection('outgoing')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    direction === 'outgoing'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Surat Keluar
                </button>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Agenda Otomatis: {agendaNumber || 'Otomatis'}
              </span>
            </div>
          )}

          {/* Primary Upload Dropzone */}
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
              className={`border border-dashed rounded-xl text-center transition-colors ${
                queuedFiles.length === 0 && !isEdit ? 'p-8' : 'p-4'
              } ${
                isDragging
                  ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30'
              }`}
            >
              <Upload
                className={`mx-auto text-emerald-700 dark:text-emerald-400 mb-2 ${
                  queuedFiles.length === 0 && !isEdit ? 'w-8 h-8' : 'w-5 h-5'
                }`}
              />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Seret & lepas dokumen surat ke sini, atau{' '}
                <label className="text-emerald-700 dark:text-emerald-400 underline cursor-pointer">
                  pilih file
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      addFilesToQueue(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                PDF, JPG, PNG (dibaca otomatis oleh AI), serta DOC, DOCX, XLS, XLSX · maks. 20 MB
              </p>
            </div>

            {/* Queued Files */}
            {queuedFiles.length > 0 && (
              <div className="space-y-2">
                {queuedFiles.map((qf) => {
                  const isAiEligible =
                    canUseAi &&
                    (['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(qf.file.type) ||
                      /\.(pdf|jpe?g|png)$/i.test(qf.file.name));
                  return (
                    <div
                      key={qf.id}
                      className="p-2.5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs font-medium truncate max-w-[240px]">
                            {qf.file.name}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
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
                              onClick={() => handleRunAiExtract(qf.file, false)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 rounded transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Sparkles className="w-3 h-3" />
                              {aiLoading ? 'Membaca...' : 'Baca Ulang AI'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setQueuedFiles((prev) => prev.filter((x) => x.id !== qf.id))
                            }
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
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

            {/* Auto-Extraction Status Banner */}
            {autoFillStatus !== 'idle' && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                  autoFillStatus === 'analyzing'
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                    : autoFillStatus === 'ai_done'
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : autoFillStatus === 'ai_error'
                    ? 'border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                }`}
              >
                {autoFillStatus === 'analyzing' ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin mt-0.5" />
                ) : autoFillStatus === 'ai_done' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5" />
                ) : autoFillStatus === 'ai_error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0 text-slate-500 mt-0.5" />
                )}
                <p className="leading-relaxed">{autoFillMessage}</p>
              </div>
            )}
          </div>

          {/* Clean Auto-Filled Summary Preview (Create mode when a file is queued) */}
          {!isEdit && queuedFiles.length > 0 && !showManualForm && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Ringkasan Otomatis Sistem
                </p>
                <button
                  type="button"
                  onClick={() => setShowManualForm(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <PencilLine className="w-3.5 h-3.5" />
                  Ubah Data Manual
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Nomor Surat</span>
                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {letterNumber.trim()
                      ? letterNumber
                      : direction === 'outgoing'
                      ? 'Diterbitkan otomatis saat disimpan'
                      : `ARSIP/${agendaNumber}`}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Tanggal Surat</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    {letterDate || '-'}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500 dark:text-slate-400 block">Perihal</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {subject || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">{partyLabel}</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {partyValue || 'Belum terdeteksi'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">
                    Jenis · Klasifikasi · Unit
                  </span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {selectedTypeObj?.name || '-'} · {selectedClassObj?.code || '-'} ·{' '}
                    {selectedUnitObj?.name || '-'}
                  </span>
                </div>
              </div>
              {duplicateLetterMatch && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Nomor surat ini sudah tercatat pada: {duplicateLetterMatch.subject}
                </p>
              )}
              {activeSopHints.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Catatan SOP Pedoman Administrasi 2025:
                  </p>
                  {activeSopHints.map((h) => (
                    <p
                      key={h.ruleRef + h.label}
                      className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed"
                    >
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {h.label} ({h.ruleRef})
                      </span>{' '}
                      — {h.detail}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Toggle button when no file yet or manual edit toggle */}
          {!isEdit && (
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowManualForm((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {showManualForm ? (
                  <>
                    <ChevronUp className="w-4 h-4" />
                    Sembunyikan Formulir Manual
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    {queuedFiles.length === 0
                      ? 'Atau isi data surat secara manual tanpa file'
                      : 'Tampilkan & ubah seluruh kolom surat'}
                  </>
                )}
              </button>
            </div>
          )}

          {/* Editable Form Fields (Hidden by default on fast upload create mode) */}
          {(isEdit || showManualForm) && (
            <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nomor Agenda (otomatis jika kosong)
                  </label>
                  <input
                    type="text"
                    value={agendaNumber}
                    onChange={(e) => setAgendaNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nomor Surat (otomatis jika kosong)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={letterNumber}
                      onChange={(e) => setLetterNumber(e.target.value)}
                      placeholder={
                        direction === 'outgoing'
                          ? 'Otomatis saat disimpan / klik Otomatis'
                          : 'Terdeteksi dari surat asli'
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
                    Perihal Surat
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Otomatis dari isi dokumen atau nama file"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal Surat
                  </label>
                  <input
                    type="date"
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
                    Jenis Surat
                  </label>
                  <select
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
                    Kode Klasifikasi
                  </label>
                  <select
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
                    {direction === 'incoming' ? 'Unit Kerja Tujuan' : 'Unit Kerja Penerbit'}
                  </label>
                  <select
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
                  {showOptional
                    ? 'Sembunyikan Informasi Tambahan'
                    : 'Tampilkan Informasi Tambahan (Opsional)'}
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
                        Catatan / Ringkasan Isi Surat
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
            </div>
          )}

          {/* Optional Direct Submission to Target Satker & WA Notification */}
          {!isEdit && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3 text-xs">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                  <MessageCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  Langsung ajukan ke Satker tujuan & siapkan notif WhatsApp
                </span>
                <input
                  type="checkbox"
                  checked={submitNow}
                  onChange={(e) => setSubmitNow(e.target.checked)}
                  className="accent-emerald-700"
                />
              </label>

              {submitNow && (
                <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Satker Tujuan</label>
                    <select
                      value={submitTargetUnitId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSubmitTargetUnitId(nextId);
                        const found = activeUnits.find((u) => u.id === nextId);
                        setSubmitRecipientName(
                          found?.headName || (found ? `Kepala ${found.name}` : '')
                        );
                        setSubmitRecipientWa(found?.whatsapp || '');
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      {activeUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">
                      Nama Penerima <span className="font-normal text-slate-500">(Satker / manual)</span>
                    </label>
                    <input
                      type="text"
                      value={submitRecipientName}
                      onChange={(e) => setSubmitRecipientName(e.target.value)}
                      placeholder="Nama pejabat / kepala Satker"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">
                      No. WA Penerima <span className="font-normal text-slate-500">(Satker / manual)</span>
                    </label>
                    <input
                      type="text"
                      value={submitRecipientWa}
                      onChange={(e) => setSubmitRecipientWa(e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">
                      Nama Pengirim <span className="font-normal text-slate-500">(akun / manual)</span>
                    </label>
                    <input
                      type="text"
                      value={submitSenderName}
                      onChange={(e) => setSubmitSenderName(e.target.value)}
                      placeholder="Nama lengkap pengirim"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">
                      No. WA Pengirim <span className="font-normal text-slate-500">(akun / manual)</span>
                    </label>
                    <input
                      type="text"
                      value={submitSenderWa}
                      onChange={(e) => setSubmitSenderWa(e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Maksud & Tujuan Pengajuan</label>
                    <input
                      type="text"
                      value={submitPurpose}
                      onChange={(e) => setSubmitPurpose(e.target.value)}
                      placeholder="Contoh: Mohon persetujuan / disposisi Kepala Pesantren"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          {/* Inline Upload Error Banner with Safe Fallback */}
          {uploadErrorState && (
            <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/40 text-red-900 dark:text-red-200 text-xs space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <p className="leading-relaxed">{uploadErrorState.message}</p>
              </div>
              {uploadErrorState.backendMissing && !isEdit && (
                <div className="flex flex-wrap gap-2 pl-6">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void executeSubmit(true)}
                    className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {submitNow
                      ? 'Simpan & Ajukan Tanpa File Lampiran'
                      : 'Simpan Data Surat Tanpa File Lampiran'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadErrorState(null)}
                    className="px-3 py-1.5 font-medium text-red-800 dark:text-red-200 bg-white/80 dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              )}
            </div>
          )}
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
            disabled={saving || aiLoading}
            onClick={handleSubmit}
            className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            {saving
              ? 'Menyimpan...'
              : aiLoading
              ? 'Membaca Dokumen...'
              : isEdit
              ? 'Simpan Perubahan'
              : submitNow
              ? 'Simpan, Ajukan & Notif WA'
              : 'Simpan & Arsipkan'}
          </button>
        </div>
      </div>
    </div>
  );
}
