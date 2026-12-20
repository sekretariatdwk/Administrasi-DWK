export type UserRole =
  | 'super_admin'
  | 'admin_persuratan'
  | 'operator'
  | 'pimpinan'
  | 'viewer';

export type UserStatus = 'pending' | 'active' | 'disabled';

export type NavSectionId =
  | 'dashboard'
  | 'surat-masuk'
  | 'surat-keluar'
  | 'register-surat'
  | 'disposisi-surat'
  | 'pengajuan-surat'
  | 'penomoran-surat'
  | 'semua-arsip'
  | 'klasifikasi-arsip'
  | 'folder-arsip'
  | 'arsip-favorit'
  | 'arsip-permanen'
  | 'tempat-sampah'
  | 'rekapitulasi-surat'
  | 'statistik-persuratan'
  | 'ekspor-data'
  | 'data-lembaga-unit'
  | 'jenis-surat'
  | 'kode-klasifikasi'
  | 'manajemen-pengguna'
  | 'riwayat-aktivitas'
  | 'backup-restore'
  | 'pedoman-sop'
  | 'pengaturan';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  jabatan?: string;
  role: UserRole;
  status: UserStatus;
  unitId?: string;
  unitName?: string;
  allowedUnitIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserDirectoryEntry {
  uid: string;
  displayName: string;
  jabatan?: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  unitId?: string;
  unitName?: string;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  code: string;
  name: string;
  type: 'yayasan' | 'lembaga_induk' | 'pondok_pesantren' | 'organisasi';
  address?: string;
  phone?: string;
  email?: string;
  headName?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrganizationalUnit {
  id: string;
  orgId: string;
  parentId?: string;
  code: string;
  name: string;
  level: 'biro' | 'bidang' | 'divisi' | 'unit_pendidikan' | 'sekretariat' | 'lainnya';
  headName?: string;
  whatsapp?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LetterType {
  id: string;
  code: string;
  name: string;
  description?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassificationCode {
  id: string;
  code: string;
  name: string;
  description?: string;
  activeYears: number;
  inactiveYears: number;
  finalAction: 'permanen' | 'musnah' | 'tinjau';
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NumberingFormat {
  id: string;
  name: string;
  pattern: string;
  orgCode?: string;
  resetPolicy: 'per_tahun' | 'per_kategori' | 'berkelanjutan';
  padDigits: number;
  isDefault: boolean;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface NumberingSequence {
  id: string;
  year: number;
  categoryKey: string;
  lastNumber: number;
  updatedAt?: unknown;
}

export interface NumberingHistoryEntry {
  id: string;
  letterNumber: string;
  sequenceNumber: number;
  year: number;
  categoryKey: string;
  status: 'terbit' | 'reservasi' | 'batal';
  subject?: string;
  archiveId?: string;
  unitId?: string;
  cancelReason?: string;
  issuedByUid: string;
  issuedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LetterPriority = 'biasa' | 'penting' | 'segera' | 'sangat_segera';
export type ConfidentialityLevel = 'biasa' | 'terbatas' | 'rahasia' | 'sangat_rahasia';
export type FollowUpStatus = 'belum' | 'proses' | 'selesai';
export type ArchiveStatus = 'belum_diarsipkan' | 'diarsipkan';
export type LifecycleStatus = 'aktif' | 'inaktif' | 'permanen' | 'peninjauan_retensi' | 'sampah';
export type DeliveryStatus = 'draf' | 'siap_kirim' | 'terkirim' | 'diterima_tujuan' | 'tidak_berlaku';

export interface ArchiveRecord {
  id: string;
  archiveUid: string;
  direction: 'incoming' | 'outgoing';
  agendaNumber: string;
  letterNumber: string;
  letterDate: string;
  receivedOrSentDate?: string;
  senderName?: string;
  senderInstitution?: string;
  recipientName?: string;
  recipientInstitution?: string;
  signerName?: string;
  deliveryMethod?: string;
  deliveryStatus?: DeliveryStatus;
  subject: string;
  letterTypeId: string;
  letterTypeName: string;
  classificationCode: string;
  classificationName?: string;
  unitId: string;
  unitName: string;
  year: number;
  month: number;
  priority: LetterPriority;
  confidentiality: ConfidentialityLevel;
  isRestrictedConfidential: boolean;
  followUpStatus: FollowUpStatus;
  archiveStatus: ArchiveStatus;
  lifecycleStatus: LifecycleStatus;
  retentionUntil?: string;
  physicalLocation?: string;
  notes?: string;
  tags?: string[];
  isFavorite: boolean;
  isDemoData?: boolean;
  mainDocumentId?: string;
  signedDocumentId?: string;
  draftDocumentId?: string;
  relatedArchiveIds?: string[];
  searchKeywords?: string;
  ocrTextExcerpt?: string;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
  deleteReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArchiveDocument {
  id: string;
  archiveId: string;
  fileId: string;
  accessKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  docRole: 'utama' | 'draf' | 'resmi_ttd' | 'pendukung';
  version: number;
  confidentiality: ConfidentialityLevel;
  isRestrictedConfidential: boolean;
  unitId: string;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt?: unknown;
}

export interface DocumentVersion {
  id: string;
  archiveId: string;
  documentId: string;
  version: number;
  fileId: string;
  accessKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  changeNote?: string;
  isRestrictedConfidential: boolean;
  unitId: string;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt?: unknown;
}

export interface Disposition {
  id: string;
  archiveId: string;
  letterNumber: string;
  letterSubject: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  toUnitId: string;
  toUnitName: string;
  instruction: string;
  dispositionDate: string;
  dueDate?: string;
  status: 'menunggu' | 'diterima' | 'dalam_proses' | 'selesai';
  followUpNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
  createdAt?: unknown;
}

export interface BackupHistoryEntry {
  id: string;
  type: 'manual' | 'pre_restore';
  recordCount: number;
  fileCount: number;
  totalBytes: number;
  checksum: string;
  status: 'berhasil' | 'gagal';
  notes?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
}

export interface SystemSettings {
  id: string;
  institutionName: string;
  institutionShortName: string;
  institutionAddress?: string;
  institutionPhone?: string;
  institutionEmail?: string;
  institutionWebsite?: string;
  logoUrl?: string;
  kopHeaderLine1?: string;
  kopHeaderLine2?: string;
  kopHeaderLine3?: string;
  defaultSignatoryName?: string;
  defaultSignatoryTitle?: string;
  defaultNumberingPattern?: string;
  aiEnabled: boolean;
  aiAllowConfidential: boolean;
  updatedByUid: string;
  updatedAt?: unknown;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Administrator',
  admin_persuratan: 'Administrator Persuratan',
  operator: 'Operator',
  pimpinan: 'Pimpinan',
  viewer: 'Viewer',
};

export const PRIORITY_LABELS: Record<LetterPriority, string> = {
  biasa: 'Biasa',
  penting: 'Penting',
  segera: 'Segera',
  sangat_segera: 'Sangat Segera',
};

export const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, string> = {
  biasa: 'Biasa / Terbuka',
  terbatas: 'Terbatas',
  rahasia: 'Rahasia',
  sangat_rahasia: 'Sangat Rahasia',
};

export const FOLLOWUP_LABELS: Record<FollowUpStatus, string> = {
  belum: 'Belum Ditindaklanjuti',
  proses: 'Dalam Proses',
  selesai: 'Selesai',
};

export const ARCHIVE_STATUS_LABELS: Record<ArchiveStatus, string> = {
  belum_diarsipkan: 'Belum Diarsipkan',
  diarsipkan: 'Terarsip',
};

export const LIFECYCLE_LABELS: Record<LifecycleStatus, string> = {
  aktif: 'Arsip Aktif',
  inaktif: 'Arsip Inaktif',
  permanen: 'Arsip Permanen',
  peninjauan_retensi: 'Peninjauan Retensi',
  sampah: 'Tempat Sampah',
};

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  draf: 'Draf',
  siap_kirim: 'Siap Kirim',
  terkirim: 'Terkirim',
  diterima_tujuan: 'Diterima Tujuan',
  tidak_berlaku: 'Dibatalkan / Tidak Berlaku',
};

export const DISPOSITION_STATUS_LABELS: Record<Disposition['status'], string> = {
  menunggu: 'Menunggu',
  diterima: 'Diterima',
  dalam_proses: 'Dalam Proses',
  selesai: 'Selesai',
};

export const BOOTSTRAP_ADMIN_EMAIL = 'adarullughahwalkaromah@gmail.com';
export const DEFAULT_INSTITUTION_NAME = 'Pondok Pesantren Darul Lughah Wal Karomah';
export const DEFAULT_INSTITUTION_SHORT = 'PP DWK';
export const DEFAULT_INSTITUTION_LOGO = '/assets/aistudio/logo_890120b2.png';
