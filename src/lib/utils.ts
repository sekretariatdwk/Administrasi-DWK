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
    month: number;
    year: number;
  }
): string {
  const padded = String(params.seq).padStart(Math.max(1, params.padDigits), '0');
  const month2 = String(params.month).padStart(2, '0');
  return pattern
    .replaceAll('{NO}', padded)
    .replaceAll('{LEMBAGA}', params.orgCode || 'LMB')
    .replaceAll('{UNIT}', params.unitCode || 'SEK')
    .replaceAll('{JENIS}', params.typeCode || 'SRT')
    .replaceAll('{KLASIFIKASI}', params.classCode || '00')
    .replaceAll('{ROMAWI}', toRomanMonth(params.month))
    .replaceAll('{BULAN}', month2)
    .replaceAll('{TAHUN}', String(params.year));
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
