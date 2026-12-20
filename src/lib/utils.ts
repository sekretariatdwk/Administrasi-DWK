import type { ArchiveRecord, UserAccount, UserRole } from '../types/simarsip';

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
];

export function toRomanMonth(month1To12: number): string {
  return ROMAN_MONTHS[(month1To12 - 1 + 12) % 12] || 'I';
}

export function todayJakartaIso(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function formatTanggalIndonesia(dateInput?: string | Date | unknown): string {
  if (!dateInput) return '-';
  try {
    let date: Date;
    if (dateInput instanceof Date) {
      date = dateInput;
    } else if (typeof dateInput === 'object' && dateInput !== null && 'toDate' in dateInput) {
      date = (dateInput as { toDate: () => Date }).toDate();
    } else {
      const str = String(dateInput).trim();
      if (!str) return '-';
      date = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00+07:00`) : new Date(str);
    }
    if (Number.isNaN(date.getTime())) return String(dateInput);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return String(dateInput);
  }
}

export function formatTanggalPendek(dateInput?: string | Date | unknown): string {
  if (!dateInput) return '-';
  try {
    let date: Date;
    if (dateInput instanceof Date) {
      date = dateInput;
    } else if (typeof dateInput === 'object' && dateInput !== null && 'toDate' in dateInput) {
      date = (dateInput as { toDate: () => Date }).toDate();
    } else {
      const str = String(dateInput).trim();
      if (!str) return '-';
      date = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00+07:00`) : new Date(str);
    }
    if (Number.isNaN(date.getTime())) return String(dateInput);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(date);
  } catch {
    return String(dateInput);
  }
}

export function formatWaktuIndonesia(dateInput?: unknown): string {
  if (!dateInput) return '-';
  try {
    let date: Date;
    if (dateInput instanceof Date) {
      date = dateInput;
    } else if (typeof dateInput === 'object' && dateInput !== null && 'toDate' in dateInput) {
      date = (dateInput as { toDate: () => Date }).toDate();
    } else {
      date = new Date(String(dateInput));
    }
    if (Number.isNaN(date.getTime())) return '-';
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date) + ' WIB'
    );
  } catch {
    return '-';
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function compileLetterNumberPattern(
  pattern: string,
  params: {
    seq: number;
    padDigits: number;
    orgCode: string;
    unitCode: string;
    typeCode: string;
    classCode: string;
    objectCode?: 'A' | 'B';
    perihalCode?: '01' | '02' | '03';
    month: number;
    year: number;
  }
): string {
  const padded = String(params.seq).padStart(Math.max(1, params.padDigits), '0');
  const month2 = String(params.month).padStart(2, '0');
  const issuer = params.unitCode || params.orgCode || 'PP.DWK';
  const objCode = params.objectCode || 'A';
  const perihal = params.perihalCode || '03';
  return pattern
    .replaceAll('{NO}', padded)
    .replaceAll('{PENGELUAR}', issuer)
    .replaceAll('{LEMBAGA}', params.orgCode || 'PP.DWK')
    .replaceAll('{UNIT}', issuer)
    .replaceAll('{OBJEK}', objCode)
    .replaceAll('{PERIHAL}', perihal)
    .replaceAll('{JENIS}', params.typeCode || 'SRT')
    .replaceAll('{KLASIFIKASI}', params.classCode || '00')
    .replaceAll('{ROMAWI}', toRomanMonth(params.month))
    .replaceAll('{BULAN}', month2)
    .replaceAll('{TAHUN}', String(params.year));
}

export function inferOfficialPerihalCode(letterTypeName = '', subject = ''): '01' | '02' | '03' {
  const hay = `${letterTypeName} ${subject}`.toLowerCase();
  if (hay.includes('undangan')) return '01';
  if (hay.includes('keputusan') || hay.includes('peraturan') || /\bsk\b/.test(hay)) return '02';
  return '03';
}

export function inferOfficialObjectCode(
  recipientOrSenderInstitution = '',
  subject = ''
): 'A' | 'B' {
  const hay = `${recipientOrSenderInstitution} ${subject}`.toLowerCase();
  if (!hay.trim()) return 'A';
  if (
    hay.includes('dwk') ||
    hay.includes('darul lughah') ||
    hay.includes('internal') ||
    hay.includes('madin') ||
    hay.includes('biro ') ||
    hay.includes('asrama') ||
    hay.includes('wali santri') ||
    hay.includes('pengurus') ||
    hay.includes('kepala pesantren') ||
    hay.includes('madrasah') ||
    hay.includes("ma'had aly")
  ) {
    return 'A';
  }
  return 'B';
}

export function buildInventoryCode(params: {
  satkerCode: string;
  typeCode: string;
  areaCode: string;
  roomNumber: string;
  month: number;
  seq: number;
}): string {
  const satker = (params.satkerCode || 'PP.DWK').trim();
  const jenis = (params.typeCode || 'C').trim().toUpperCase();
  const area = (params.areaCode || '1').trim();
  const room = (params.roomNumber || '01').trim();
  const bulan = Math.max(1, Math.min(12, Number(params.month) || 1));
  const urut = String(Math.max(1, Number(params.seq) || 1)).padStart(4, '0');
  return `INV-${satker}/${jenis}/${area}-${room}/${bulan}/${urut}`;
}

export interface SopRuleHint {
  ruleRef: string;
  minDaysBefore?: number;
  label: string;
  detail: string;
}

export function getSopRuleHintForLetter(
  letterTypeName = '',
  subject = '',
  direction: 'incoming' | 'outgoing' = 'incoming',
  objectCode: 'A' | 'B' = 'A'
): SopRuleHint[] {
  const hay = `${letterTypeName} ${subject}`.toLowerCase();
  const hints: SopRuleHint[] = [];

  if (hay.includes('surat tugas') || hay.includes('penugasan')) {
    hints.push({
      ruleRef: 'Pasal 42',
      minDaysBefore: 2,
      label: 'Tenggat Surat Tugas: H-2',
      detail: 'Wajib diterima Sekretariat paling lambat 2 hari sebelum pelaksanaan & melampirkan undangan/permohonan panitia.',
    });
  }
  if (hay.includes('rekomendasi')) {
    hints.push({
      ruleRef: 'Pasal 38',
      minDaysBefore: 3,
      label: 'Tenggat Rekomendasi Kegiatan: H-3',
      detail: 'Wajib masuk Sekretariat paling lambat 3 hari sebelum pelaksanaan kegiatan.',
    });
  }
  if (hay.includes('kunjungan') || hay.includes('audiensi') || hay.includes('studi banding')) {
    hints.push({
      ruleRef: 'Pasal 39',
      minDaysBefore: 7,
      label: 'Tenggat Permohonan Kunjungan: H-7',
      detail: 'Wajib masuk Sekretariat paling lambat 7 hari sebelum pelaksanaan kunjungan.',
    });
  }
  if (hay.includes('notulensi')) {
    hints.push({
      ruleRef: 'Pasal 30–31',
      label: 'Kelengkapan Notulensi',
      detail: 'Wajib ditandatangani pimpinan rapat & notulis, dilampiri surat undangan dan daftar hadir.',
    });
  }
  if (direction === 'outgoing') {
    hints.push({
      ruleRef: 'Pasal 5 & 7',
      label: 'Cek & Paraf Kabag Admin',
      detail: 'Surat keluar wajib dicek Kabag Administrasi & Regulasi sebelum ditandatangani & distempel. Setelah dikirim tidak boleh diubah.',
    });
    hints.push({
      ruleRef: 'Pasal 4 ayat 4',
      label: objectCode === 'B' ? 'Amplop: Wajib Ber-Kop (Eksternal B)' : 'Amplop: Tanpa Amplop (Internal A)',
      detail:
        objectCode === 'B'
          ? 'Penulisan tujuan di amplop diawali "Kepada" tanpa kata "Yth".'
          : 'Surat untuk internal naungan Yayasan DWK diberikan tanpa amplop.',
    });
  }
  return hints;
}

export function generateArchiveUid(year: number): string {
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `ARS-${year}-${ts}${rand}`;
}

export function generateDocId(prefix = 'doc'): string {
  const rand = Math.random().toString(36).substring(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function buildSearchKeywords(record: Partial<ArchiveRecord>): string {
  const parts = [
    record.archiveUid,
    record.agendaNumber,
    record.letterNumber,
    record.subject,
    record.senderName,
    record.senderInstitution,
    record.recipientName,
    record.recipientInstitution,
    record.letterTypeName,
    record.classificationCode,
    record.unitName,
    record.notes,
    ...(record.tags || []),
  ]
    .filter(Boolean)
    .map((s) => String(s).trim().toLowerCase());
  return parts.join(' ').slice(0, 950);
}

export function clampStr(val: string | undefined, max: number): string {
  if (!val) return '';
  return val.trim().slice(0, max);
}

// Role capabilities
export function canCreateArchive(role?: UserRole): boolean {
  return role === 'super_admin' || role === 'admin_persuratan' || role === 'operator';
}

export function canEditArchive(role?: UserRole, record?: ArchiveRecord): boolean {
  if (!role) return false;
  if (role === 'super_admin' || role === 'admin_persuratan') return true;
  if (role === 'operator') {
    if (!record) return true;
    return !record.isRestrictedConfidential && record.lifecycleStatus !== 'permanen';
  }
  return false;
}

export function canDeleteToTrash(role?: UserRole): boolean {
  return role === 'super_admin' || role === 'admin_persuratan' || role === 'operator';
}

export function canPermanentDelete(role?: UserRole): boolean {
  return role === 'super_admin';
}

export function canManageDispositions(role?: UserRole): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin_persuratan' ||
    role === 'pimpinan' ||
    role === 'operator'
  );
}

export function canManageNumbering(role?: UserRole): boolean {
  return role === 'super_admin' || role === 'admin_persuratan' || role === 'operator';
}

export function canManageMasterData(role?: UserRole): boolean {
  return role === 'super_admin' || role === 'admin_persuratan';
}

export function canManageUsersAndSettings(role?: UserRole): boolean {
  return role === 'super_admin';
}

export function canViewAuditAndReports(role?: UserRole): boolean {
  return role === 'super_admin' || role === 'admin_persuratan' || role === 'pimpinan';
}

export function canAccessConfidential(user?: UserAccount | null): boolean {
  if (!user) return false;
  return (
    user.role === 'super_admin' ||
    user.role === 'admin_persuratan' ||
    user.role === 'pimpinan'
  );
}
