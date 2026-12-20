import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  type ArchiveDocument,
  type ArchiveRecord,
  type AuditLogEntry,
  type BackupHistoryEntry,
  type ClassificationCode,
  type Disposition,
  type DocumentVersion,
  type LetterType,
  type NumberingFormat,
  type NumberingHistoryEntry,
  type Organization,
  type OrganizationalUnit,
  type SystemSettings,
  type UserAccount,
  type UserDirectoryEntry,
} from '../types/simarsip';
import {
  buildSearchKeywords,
  clampStr,
  compileLetterNumberPattern,
  generateArchiveUid,
  generateDocId,
  todayJakartaIso,
} from '../lib/utils';
import {
  PPDWK_CLASSIFICATIONS,
  PPDWK_LETTER_TYPES,
  PPDWK_OFFICIAL_IDENTITY,
  PPDWK_SATKER_LIST,
} from '../data/ppdwkRegulation';

function cleanPayload<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) {
      out[k] = v;
    }
  }
  return out as T;
}

export async function ensureUserProfile(fbUser: User): Promise<UserAccount> {
  const uid = fbUser.uid;
  const userRef = doc(db, 'users', uid);
  const dirRef = doc(db, 'user_directory', uid);
  const isBootstrap = (fbUser.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserAccount;
    }

    const displayName = clampStr(fbUser.displayName || fbUser.email?.split('@')[0] || 'Pengguna Baru', 120);
    const newAccount: Record<string, unknown> = {
      uid,
      email: clampStr(fbUser.email || '', 200),
      displayName,
      jabatan: isBootstrap ? 'Administrator Utama' : 'Menunggu Penugasan',
      role: isBootstrap ? 'super_admin' : 'viewer',
      status: isBootstrap ? 'active' : 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const dirEntry: Record<string, unknown> = {
      uid,
      displayName,
      jabatan: isBootstrap ? 'Administrator Utama' : 'Menunggu Penugasan',
      role: isBootstrap ? 'super_admin' : 'viewer',
      status: isBootstrap ? 'active' : 'pending',
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newAccount);
    await setDoc(dirRef, dirEntry);

    return {
      uid,
      email: String(newAccount.email),
      displayName,
      jabatan: String(newAccount.jabatan),
      role: newAccount.role as UserAccount['role'],
      status: newAccount.status as UserAccount['status'],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function fetchSystemSettings(): Promise<SystemSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'main'));
    return snap.exists() ? (snap.data() as SystemSettings) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_settings/main');
  }
}

export async function logAudit(params: {
  actor: UserAccount;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
}) {
  const id = generateDocId('log');
  try {
    await setDoc(
      doc(db, 'audit_logs', id),
      cleanPayload({
        id,
        actorUid: params.actor.uid,
        actorName: clampStr(params.actor.displayName, 120),
        actorRole: params.actor.role,
        action: clampStr(params.action, 80),
        entityType: clampStr(params.entityType, 60),
        entityId: clampStr(params.entityId, 128),
        summary: clampStr(params.summary, 500),
        beforeSummary: params.beforeSummary ? clampStr(params.beforeSummary, 1000) : undefined,
        afterSummary: params.afterSummary ? clampStr(params.afterSummary, 1000) : undefined,
        createdAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
  }
}

const INITIAL_LETTER_TYPES = PPDWK_LETTER_TYPES.map((lt) => ({
  id: lt.id,
  code: lt.code,
  name: lt.name,
  description: lt.description,
}));

const INITIAL_CLASSIFICATIONS = PPDWK_CLASSIFICATIONS.map((cls) => ({
  id: cls.id,
  code: cls.code,
  name: cls.name,
  description: cls.description,
  activeYears: cls.activeYears,
  inactiveYears: cls.inactiveYears,
  finalAction: cls.finalAction,
}));

/**
 * Sinkronisasi idempoten seluruh data master resmi sesuai
 * Peraturan Kepala Pesantren Nomor 02 Tahun 2025 tentang Pedoman Administrasi.
 * Tidak menghapus/mengubah data arsip yang sudah ada.
 */
export async function syncOfficialPpdwkMasterData(user: UserAccount): Promise<{
  satkerCount: number;
  letterTypeCount: number;
  classificationCount: number;
}> {
  if (user.role !== 'super_admin') {
    throw new Error('Hanya Super Administrator yang dapat menyinkronkan data master resmi.');
  }

  let currentStepPath = 'system_settings/main';
  try {
    // 1. Read current docs once so we strictly satisfy create (needs createdAt) vs update (preserves createdAt)
    const [settingsSnap, orgSnap, existingUnitsSnap, existingLtSnap, existingClsSnap] =
      await Promise.all([
        getDoc(doc(db, 'system_settings', 'main')),
        getDoc(doc(db, 'organizations', 'org_utama')),
        getDocs(collection(db, 'organizational_units')),
        getDocs(collection(db, 'letter_types')),
        getDocs(collection(db, 'classification_codes')),
      ]);

    const existingUnitMap = new Map<string, Record<string, unknown>>();
    existingUnitsSnap.forEach((d) => existingUnitMap.set(d.id, d.data()));
    const existingLtIds = new Set<string>(existingLtSnap.docs.map((d) => d.id));
    const existingClsIds = new Set<string>(existingClsSnap.docs.map((d) => d.id));

    const batch = writeBatch(db);

    // System settings
    currentStepPath = 'system_settings/main';
    if (settingsSnap.exists()) {
      batch.update(doc(db, 'system_settings', 'main'), {
        institutionName: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionName, 180),
        institutionShortName: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionShortName, 40),
        institutionAddress: clampStr(PPDWK_OFFICIAL_IDENTITY.address, 300),
        institutionPhone: clampStr(PPDWK_OFFICIAL_IDENTITY.phone, 60),
        institutionEmail: clampStr(user.email, 160),
        logoUrl: '/assets/aistudio/logo_890120b2.png',
        kopHeaderLine1: clampStr(PPDWK_OFFICIAL_IDENTITY.kopIndonesian, 180),
        kopHeaderLine2: clampStr(PPDWK_OFFICIAL_IDENTITY.kopRegion, 180),
        kopHeaderLine3: clampStr(PPDWK_OFFICIAL_IDENTITY.kopAddressLine, 240),
        defaultSignatoryName: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantren, 120),
        defaultSignatoryTitle: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantrenTitle, 120),
        defaultNumberingPattern: clampStr(PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern, 160),
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'system_settings', 'main'), {
        id: 'main',
        institutionName: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionName, 180),
        institutionShortName: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionShortName, 40),
        institutionAddress: clampStr(PPDWK_OFFICIAL_IDENTITY.address, 300),
        institutionPhone: clampStr(PPDWK_OFFICIAL_IDENTITY.phone, 60),
        institutionEmail: clampStr(user.email, 160),
        logoUrl: '/assets/aistudio/logo_890120b2.png',
        kopHeaderLine1: clampStr(PPDWK_OFFICIAL_IDENTITY.kopIndonesian, 180),
        kopHeaderLine2: clampStr(PPDWK_OFFICIAL_IDENTITY.kopRegion, 180),
        kopHeaderLine3: clampStr(PPDWK_OFFICIAL_IDENTITY.kopAddressLine, 240),
        defaultSignatoryName: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantren, 120),
        defaultSignatoryTitle: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantrenTitle, 120),
        defaultNumberingPattern: clampStr(PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern, 160),
        aiEnabled: true,
        aiAllowConfidential: false,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    }

    // Main organization
    currentStepPath = 'organizations/org_utama';
    if (orgSnap.exists()) {
      batch.update(doc(db, 'organizations', 'org_utama'), {
        code: 'PP.DWK',
        name: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionName, 180),
        type: 'pondok_pesantren',
        address: clampStr(PPDWK_OFFICIAL_IDENTITY.address, 300),
        phone: clampStr(PPDWK_OFFICIAL_IDENTITY.phone, 50),
        email: clampStr(user.email, 160),
        headName: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantren, 120),
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'organizations', 'org_utama'), {
        id: 'org_utama',
        code: 'PP.DWK',
        name: clampStr(PPDWK_OFFICIAL_IDENTITY.institutionName, 180),
        type: 'pondok_pesantren',
        address: clampStr(PPDWK_OFFICIAL_IDENTITY.address, 300),
        phone: clampStr(PPDWK_OFFICIAL_IDENTITY.phone, 50),
        email: clampStr(user.email, 160),
        headName: clampStr(PPDWK_OFFICIAL_IDENTITY.kepalaPesantren, 120),
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 26 Official Satker
    currentStepPath = 'organizational_units';
    const officialSatkerIds = new Set<string>(PPDWK_SATKER_LIST.map((s) => s.id));
    for (const s of PPDWK_SATKER_LIST) {
      const unitRef = doc(db, 'organizational_units', s.id);
      if (existingUnitMap.has(s.id)) {
        batch.update(unitRef, {
          code: s.code,
          name: s.name,
          level: s.level,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(unitRef, {
          id: s.id,
          orgId: 'org_utama',
          code: s.code,
          name: s.name,
          level: s.level,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Official Letter Types
    currentStepPath = 'letter_types';
    for (const lt of PPDWK_LETTER_TYPES) {
      const desc = clampStr(
        `${lt.group === 'statuter' ? '[Statuter]' : '[Non-Statuter]'} Kode Perihal ${lt.perihalCode} — ${lt.description}`,
        300
      );
      const ltRef = doc(db, 'letter_types', lt.id);
      if (existingLtIds.has(lt.id)) {
        batch.update(ltRef, {
          code: lt.code,
          name: clampStr(lt.name, 120),
          description: desc,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ltRef, {
          id: lt.id,
          code: lt.code,
          name: clampStr(lt.name, 120),
          description: desc,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Official Classification Codes
    currentStepPath = 'classification_codes';
    for (const cls of PPDWK_CLASSIFICATIONS) {
      const clsRef = doc(db, 'classification_codes', cls.id);
      if (existingClsIds.has(cls.id)) {
        batch.update(clsRef, {
          code: cls.code,
          name: clampStr(cls.name, 160),
          description: clampStr(cls.description, 400),
          activeYears: cls.activeYears,
          inactiveYears: cls.inactiveYears,
          finalAction: cls.finalAction,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(clsRef, {
          id: cls.id,
          code: cls.code,
          name: clampStr(cls.name, 160),
          description: clampStr(cls.description, 400),
          activeYears: cls.activeYears,
          inactiveYears: cls.inactiveYears,
          finalAction: cls.finalAction,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Official Numbering Format (no createdAt required by rules)
    currentStepPath = 'numbering_formats/fmt_standar';
    batch.set(doc(db, 'numbering_formats', 'fmt_standar'), {
      id: 'fmt_standar',
      name: 'Format Resmi PP DWK (Peraturan No. 02 Th. 2025)',
      pattern: clampStr(PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern, 160),
      orgCode: 'PP.DWK',
      resetPolicy: 'per_tahun',
      padDigits: 3,
      isDefault: true,
      isActive: true,
      updatedAt: serverTimestamp(),
    });

    currentStepPath = 'sync_master_batch (commit)';
    await batch.commit();

    // Nonaktifkan seluruh unit lama/duplikat non-resmi (seperti SKR, HMS, KPS, KEU, MAD, SEK)
    // Dijalankan terpisah agar dokumen lama yang formatnya korup tidak menggagalkan sinkronisasi 26 Satker resmi.
    for (const [existingId, existingData] of existingUnitMap.entries()) {
      if (officialSatkerIds.has(existingId)) continue;
      if (existingData.isActive === false) continue;
      try {
        await updateDoc(doc(db, 'organizational_units', existingId), {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Lewati jika dokumen lama memiliki field tidak valid di luar skema resmi
      }
    }

    currentStepPath = 'audit_logs';
    await logAudit({
      actor: user,
      action: 'SINKRON_REGULASI_2025',
      entityType: 'system_settings',
      entityId: 'main',
      summary: `Menyinkronkan ${PPDWK_SATKER_LIST.length} satker, ${PPDWK_LETTER_TYPES.length} jenis surat, ${PPDWK_CLASSIFICATIONS.length} klasifikasi, kop surat, dan format penomoran sesuai Peraturan No. 02 Tahun 2025.`,
    });

    return {
      satkerCount: PPDWK_SATKER_LIST.length,
      letterTypeCount: PPDWK_LETTER_TYPES.length,
      classificationCount: PPDWK_CLASSIFICATIONS.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, currentStepPath);
  }
}

export async function bootstrapInitialMasterData(user: UserAccount): Promise<boolean> {
  if (user.role !== 'super_admin') return false;

  try {
    const settingsSnap = await getDoc(doc(db, 'system_settings', 'main'));
    if (settingsSnap.exists()) {
      const existingData = settingsSnap.data() as SystemSettings;
      const needsLogoUpdate =
        !existingData.logoUrl ||
        existingData.logoUrl === '/src/assets/images/simarsip_crest_logo_1797401006361.jpg';
      if (
        existingData.institutionName === 'Pondok Pesantren & Lembaga Pendidikan Islam' ||
        existingData.institutionShortName === 'PP.DLWK' ||
        existingData.institutionShortName === 'PP.DWK' ||
        needsLogoUpdate
      ) {
        const upgradeBatch = writeBatch(db);
        upgradeBatch.update(doc(db, 'system_settings', 'main'), {
          institutionName: 'Pondok Pesantren Darul Lughah Wal Karomah',
          institutionShortName: 'PP DWK',
          logoUrl: needsLogoUpdate ? '/assets/aistudio/logo_890120b2.png' : existingData.logoUrl,
          institutionAddress:
            existingData.institutionAddress &&
            existingData.institutionAddress !== 'Jl. Raya Pendidikan No. 01, Sekretariat Pusat Yayasan'
              ? existingData.institutionAddress
              : 'Sekretariat Pondok Pesantren Darul Lughah Wal Karomah',
          kopHeaderLine1:
            existingData.kopHeaderLine1 &&
            existingData.kopHeaderLine1 !== 'YAYASAN PENDIDIKAN DAN PONDOK PESANTREN'
              ? existingData.kopHeaderLine1
              : 'PONDOK PESANTREN DARUL LUGHAH WAL KAROMAH',
          kopHeaderLine2:
            existingData.kopHeaderLine2 &&
            existingData.kopHeaderLine2 !== 'SEKRETARIAT PUSAT TATA USAHA & KEARSIPAN'
              ? existingData.kopHeaderLine2
              : 'SEKRETARIAT PUSAT TATA USAHA & KEARSIPAN DIGITAL',
          kopHeaderLine3:
            existingData.kopHeaderLine3 &&
            !existingData.kopHeaderLine3.includes('(0321) 000-000')
              ? existingData.kopHeaderLine3
              : 'Sistem Informasi Manajemen Persuratan dan Arsip Digital (SIMARSIP)',
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
        const orgSnap = await getDoc(doc(db, 'organizations', 'org_utama'));
        if (
          orgSnap.exists() &&
          orgSnap.data()?.name === 'Pondok Pesantren & Yayasan Pendidikan Utama'
        ) {
          upgradeBatch.update(doc(db, 'organizations', 'org_utama'), {
            code: 'PP.DWK',
            name: 'Pondok Pesantren Darul Lughah Wal Karomah',
            updatedAt: serverTimestamp(),
          });
        }
        await upgradeBatch.commit();
        const ppDwkSnap = await getDoc(doc(db, 'organizational_units', 'unit_pp_dwk'));
        if (!ppDwkSnap.exists()) {
          await syncOfficialPpdwkMasterData(user);
        }
        return true;
      }
      const ppDwkSnap = await getDoc(doc(db, 'organizational_units', 'unit_pp_dwk'));
      if (!ppDwkSnap.exists()) {
        await syncOfficialPpdwkMasterData(user);
        return true;
      }
      return false;
    }

    const batch = writeBatch(db);

    batch.set(doc(db, 'system_settings', 'main'), {
      id: 'main',
      institutionName: PPDWK_OFFICIAL_IDENTITY.institutionName,
      institutionShortName: PPDWK_OFFICIAL_IDENTITY.institutionShortName,
      institutionAddress: PPDWK_OFFICIAL_IDENTITY.address,
      institutionPhone: PPDWK_OFFICIAL_IDENTITY.phone,
      institutionEmail: user.email,
      institutionWebsite: '',
      logoUrl: '/assets/aistudio/logo_890120b2.png',
      kopHeaderLine1: PPDWK_OFFICIAL_IDENTITY.kopIndonesian,
      kopHeaderLine2: PPDWK_OFFICIAL_IDENTITY.kopRegion,
      kopHeaderLine3: PPDWK_OFFICIAL_IDENTITY.kopAddressLine,
      defaultSignatoryName: PPDWK_OFFICIAL_IDENTITY.kepalaPesantren,
      defaultSignatoryTitle: PPDWK_OFFICIAL_IDENTITY.kepalaPesantrenTitle,
      defaultNumberingPattern: PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern,
      aiEnabled: true,
      aiAllowConfidential: false,
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'organizations', 'org_utama'), {
      id: 'org_utama',
      code: 'PP.DWK',
      name: PPDWK_OFFICIAL_IDENTITY.institutionName,
      type: 'pondok_pesantren',
      address: PPDWK_OFFICIAL_IDENTITY.address,
      phone: PPDWK_OFFICIAL_IDENTITY.phone,
      email: user.email,
      headName: PPDWK_OFFICIAL_IDENTITY.kepalaPesantren,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const u of PPDWK_SATKER_LIST) {
      batch.set(doc(db, 'organizational_units', u.id), {
        id: u.id,
        orgId: 'org_utama',
        code: u.code,
        name: u.name,
        level: u.level,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const lt of INITIAL_LETTER_TYPES) {
      batch.set(doc(db, 'letter_types', lt.id), {
        id: lt.id,
        code: lt.code,
        name: lt.name,
        description: lt.description,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const cls of INITIAL_CLASSIFICATIONS) {
      batch.set(doc(db, 'classification_codes', cls.id), {
        id: cls.id,
        code: cls.code,
        name: cls.name,
        description: cls.description,
        activeYears: cls.activeYears,
        inactiveYears: cls.inactiveYears,
        finalAction: cls.finalAction,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'numbering_formats', 'fmt_standar'), {
      id: 'fmt_standar',
      name: 'Format Resmi PP DWK (Peraturan No. 02 Th. 2025)',
      pattern: PPDWK_OFFICIAL_IDENTITY.officialNumberingPattern,
      orgCode: 'PP.DWK',
      resetPolicy: 'per_tahun',
      padDigits: 3,
      isDefault: true,
      isActive: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_settings/main');
  }
}

export async function fetchAllAppData(user: UserAccount) {
  const safeGet = async <T>(promise: Promise<T>, op: OperationType, path: string): Promise<T> => {
    try {
      return await promise;
    } catch (err) {
      handleFirestoreError(err, op, path);
    }
  };

  const isRestrictedViewer = user.role === 'viewer';
  const isOperator = user.role === 'operator';
  const hasAllowedList = Boolean(user.allowedUnitIds && user.allowedUnitIds.length > 0);
  const viewerUnits = hasAllowedList
    ? user.allowedUnitIds!.slice(0, 10)
    : user.unitId
    ? [user.unitId]
    : [];

  const archivesRef = collection(db, 'archives');
  let archivesQuery;
  if (isRestrictedViewer) {
    if (viewerUnits.length === 0) {
      archivesQuery = null;
    } else if (hasAllowedList) {
      archivesQuery = query(
        archivesRef,
        where('unitId', 'in', viewerUnits),
        where('isRestrictedConfidential', '==', false),
        limit(250)
      );
    } else {
      archivesQuery = query(
        archivesRef,
        where('unitId', '==', viewerUnits[0]),
        where('isRestrictedConfidential', '==', false),
        limit(250)
      );
    }
  } else if (isOperator) {
    archivesQuery = query(
      archivesRef,
      where('isRestrictedConfidential', '==', false),
      limit(250)
    );
  } else {
    archivesQuery = query(archivesRef, orderBy('createdAt', 'desc'), limit(300));
  }

  const docsRef = collection(db, 'archive_documents');
  let docsQuery;
  if (isRestrictedViewer) {
    if (viewerUnits.length === 0) {
      docsQuery = null;
    } else if (hasAllowedList) {
      docsQuery = query(
        docsRef,
        where('unitId', 'in', viewerUnits),
        where('isRestrictedConfidential', '==', false),
        limit(300)
      );
    } else {
      docsQuery = query(
        docsRef,
        where('unitId', '==', viewerUnits[0]),
        where('isRestrictedConfidential', '==', false),
        limit(300)
      );
    }
  } else if (isOperator) {
    docsQuery = query(docsRef, where('isRestrictedConfidential', '==', false), limit(300));
  } else {
    docsQuery = query(docsRef, limit(400));
  }

  const dispRef = collection(db, 'dispositions');
  const isFullDispViewer =
    user.role === 'super_admin' || user.role === 'admin_persuratan' || user.role === 'pimpinan';

  const fetchDispositions = async (): Promise<Disposition[]> => {
    if (isFullDispViewer) {
      const snap = await safeGet(
        getDocs(query(dispRef, orderBy('createdAt', 'desc'), limit(200))),
        OperationType.LIST,
        'dispositions'
      );
      return snap.docs.map((d) => d.data() as Disposition);
    }
    const queries = [
      safeGet(
        getDocs(query(dispRef, where('fromUid', '==', user.uid), limit(150))),
        OperationType.LIST,
        'dispositions'
      ),
      safeGet(
        getDocs(query(dispRef, where('toUid', '==', user.uid), limit(150))),
        OperationType.LIST,
        'dispositions'
      ),
    ];
    if (user.unitId) {
      queries.push(
        safeGet(
          getDocs(query(dispRef, where('toUnitId', '==', user.unitId), limit(150))),
          OperationType.LIST,
          'dispositions'
        )
      );
    }
    const snaps = await Promise.all(queries);
    const merged = new Map<string, Disposition>();
    for (const snap of snaps) {
      for (const docSnap of snap.docs) {
        merged.set(docSnap.id, docSnap.data() as Disposition);
      }
    }
    return Array.from(merged.values()).sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
  };

  const auditQuery =
    user.role === 'super_admin' || user.role === 'admin_persuratan' || user.role === 'pimpinan'
      ? query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(200))
      : query(collection(db, 'audit_logs'), where('actorUid', '==', user.uid), limit(100));

  const [
    settingsSnap,
    orgsSnap,
    unitsSnap,
    typesSnap,
    codesSnap,
    formatsSnap,
    numHistSnap,
    dirSnap,
    archivesSnap,
    docsSnap,
    dispositionsList,
    auditSnap,
    backupSnap,
    usersSnap,
  ] = await Promise.all([
    safeGet(getDoc(doc(db, 'system_settings', 'main')), OperationType.GET, 'system_settings/main'),
    safeGet(getDocs(query(collection(db, 'organizations'), limit(50))), OperationType.LIST, 'organizations'),
    safeGet(getDocs(query(collection(db, 'organizational_units'), limit(100))), OperationType.LIST, 'organizational_units'),
    safeGet(getDocs(query(collection(db, 'letter_types'), limit(100))), OperationType.LIST, 'letter_types'),
    safeGet(getDocs(query(collection(db, 'classification_codes'), limit(100))), OperationType.LIST, 'classification_codes'),
    safeGet(getDocs(query(collection(db, 'numbering_formats'), limit(30))), OperationType.LIST, 'numbering_formats'),
    safeGet(getDocs(query(collection(db, 'numbering_history'), orderBy('createdAt', 'desc'), limit(200))), OperationType.LIST, 'numbering_history'),
    safeGet(getDocs(query(collection(db, 'user_directory'), limit(200))), OperationType.LIST, 'user_directory'),
    archivesQuery ? safeGet(getDocs(archivesQuery), OperationType.LIST, 'archives') : Promise.resolve(null),
    docsQuery ? safeGet(getDocs(docsQuery), OperationType.LIST, 'archive_documents') : Promise.resolve(null),
    fetchDispositions(),
    safeGet(getDocs(auditQuery), OperationType.LIST, 'audit_logs'),
    user.role === 'super_admin' || user.role === 'admin_persuratan'
      ? safeGet(getDocs(query(collection(db, 'backup_history'), orderBy('createdAt', 'desc'), limit(50))), OperationType.LIST, 'backup_history')
      : Promise.resolve(null),
    user.role === 'super_admin'
      ? safeGet(getDocs(query(collection(db, 'users'), limit(200))), OperationType.LIST, 'users')
      : Promise.resolve(null),
  ]);

  return {
    settings: settingsSnap.exists() ? (settingsSnap.data() as SystemSettings) : null,
    organizations: orgsSnap.docs.map((d) => d.data() as Organization),
    units: unitsSnap.docs.map((d) => d.data() as OrganizationalUnit),
    letterTypes: typesSnap.docs.map((d) => d.data() as LetterType),
    classifications: codesSnap.docs.map((d) => d.data() as ClassificationCode),
    numberingFormats: formatsSnap.docs.map((d) => d.data() as NumberingFormat),
    numberingHistory: numHistSnap.docs.map((d) => d.data() as NumberingHistoryEntry),
    userDirectory: dirSnap.docs.map((d) => d.data() as UserDirectoryEntry),
    archives: archivesSnap ? archivesSnap.docs.map((d) => d.data() as ArchiveRecord) : [],
    documents: docsSnap ? docsSnap.docs.map((d) => d.data() as ArchiveDocument) : [],
    dispositions: dispositionsList,
    auditLogs: auditSnap.docs.map((d) => d.data() as AuditLogEntry),
    backupHistory: backupSnap ? backupSnap.docs.map((d) => d.data() as BackupHistoryEntry) : [],
    users: usersSnap ? usersSnap.docs.map((d) => d.data() as UserAccount) : [],
  };
}

export async function issueAutomaticLetterNumber(params: {
  user: UserAccount;
  format: NumberingFormat;
  orgCode: string;
  unitCode: string;
  unitId?: string;
  typeCode: string;
  classCode: string;
  objectCode?: 'A' | 'B';
  perihalCode?: '01' | '02' | '03';
  year: number;
  month: number;
  status: 'terbit' | 'reservasi';
  subject?: string;
  archiveId?: string;
}): Promise<NumberingHistoryEntry> {
  const categoryKey =
    params.format.resetPolicy === 'per_kategori'
      ? `${params.year}_${params.typeCode || 'UMUM'}`
      : params.format.resetPolicy === 'berkelanjutan'
      ? 'GLOBAL'
      : String(params.year);

  const seqId = `seq_${categoryKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const seqRef = doc(db, 'numbering_sequences', seqId);
  const histId = generateDocId('num');
  const histRef = doc(db, 'numbering_history', histId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const seqSnap = await tx.get(seqRef);
      const prevNum = seqSnap.exists() ? Number(seqSnap.data().lastNumber || 0) : 0;
      const nextNum = prevNum + 1;

      const letterNumber = compileLetterNumberPattern(params.format.pattern, {
        seq: nextNum,
        padDigits: params.format.padDigits,
        orgCode: params.orgCode || params.format.orgCode || 'PP.DWK',
        unitCode: params.unitCode,
        typeCode: params.typeCode,
        classCode: params.classCode,
        objectCode: params.objectCode || 'A',
        perihalCode: params.perihalCode || '03',
        month: params.month,
        year: params.year,
      });

      tx.set(seqRef, {
        id: seqId,
        year: params.year,
        categoryKey,
        lastNumber: nextNum,
        updatedAt: serverTimestamp(),
      });

      const histPayload = cleanPayload({
        id: histId,
        letterNumber,
        sequenceNumber: nextNum,
        year: params.year,
        categoryKey,
        status: params.status,
        subject: params.subject ? clampStr(params.subject, 300) : undefined,
        archiveId: params.archiveId,
        unitId: params.unitId,
        issuedByUid: params.user.uid,
        issuedByName: clampStr(params.user.displayName, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(histRef, histPayload);
      return histPayload as unknown as NumberingHistoryEntry;
    });

    await logAudit({
      actor: params.user,
      action: params.status === 'reservasi' ? 'RESERVASI_NOMOR' : 'TERBIT_NOMOR',
      entityType: 'numbering_history',
      entityId: histId,
      summary: `Nomor surat ${result.letterNumber} (${params.status})`,
    });

    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `numbering_sequences/${seqId}`);
  }
}

export async function cancelLetterNumber(
  user: UserAccount,
  entry: NumberingHistoryEntry,
  reason: string
) {
  try {
    await updateDoc(doc(db, 'numbering_history', entry.id), {
      status: 'batal',
      cancelReason: clampStr(reason, 300),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actor: user,
      action: 'BATAL_NOMOR',
      entityType: 'numbering_history',
      entityId: entry.id,
      summary: `Membatalkan nomor surat ${entry.letterNumber}: ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `numbering_history/${entry.id}`);
  }
}

export async function createArchiveRecord(
  user: UserAccount,
  input: Omit<
    ArchiveRecord,
    'id' | 'archiveUid' | 'isRestrictedConfidential' | 'createdByUid' | 'createdByName' | 'updatedByUid' | 'updatedByName' | 'createdAt' | 'updatedAt'
  >
): Promise<ArchiveRecord> {
  const id = generateDocId('arc');
  const archiveUid = generateArchiveUid(input.year || new Date().getFullYear());
  const isRestrictedConfidential =
    input.confidentiality === 'rahasia' || input.confidentiality === 'sangat_rahasia';

  const payload = cleanPayload({
    ...input,
    id,
    archiveUid,
    subject: clampStr(input.subject, 400),
    letterNumber: clampStr(input.letterNumber, 160),
    agendaNumber: clampStr(input.agendaNumber, 80),
    notes: input.notes ? clampStr(input.notes, 2000) : undefined,
    physicalLocation: input.physicalLocation ? clampStr(input.physicalLocation, 200) : undefined,
    tags: (input.tags || []).slice(0, 10).map((t) => clampStr(t, 40)).filter(Boolean),
    isRestrictedConfidential,
    searchKeywords: buildSearchKeywords({ ...input, archiveUid }),
    ocrTextExcerpt: input.ocrTextExcerpt ? clampStr(input.ocrTextExcerpt, 3000) : undefined,
    createdByUid: user.uid,
    createdByName: clampStr(user.displayName, 120),
    updatedByUid: user.uid,
    updatedByName: clampStr(user.displayName, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'archives', id), payload);
    await logAudit({
      actor: user,
      action: input.direction === 'incoming' ? 'TAMBAH_SURAT_MASUK' : 'TAMBAH_SURAT_KELUAR',
      entityType: 'archives',
      entityId: id,
      summary: `Mencatat ${input.direction === 'incoming' ? 'Surat Masuk' : 'Surat Keluar'} ${input.letterNumber} — ${input.subject}`,
    });
    return payload as unknown as ArchiveRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `archives/${id}`);
  }
}

export async function updateArchiveRecord(
  user: UserAccount,
  existing: ArchiveRecord,
  patch: Partial<ArchiveRecord>,
  auditSummary?: string
) {
  const {
    id: _omitId,
    archiveUid: _omitArchiveUid,
    createdByUid: _omitCreatedByUid,
    createdByName: _omitCreatedByName,
    createdAt: _omitCreatedAt,
    ...safePatch
  } = patch;

  const updateFields: Record<string, unknown> = {
    ...safePatch,
    updatedByUid: user.uid,
    updatedByName: clampStr(user.displayName, 120),
    updatedAt: serverTimestamp(),
  };

  if (patch.confidentiality !== undefined) {
    updateFields.isRestrictedConfidential =
      patch.confidentiality === 'rahasia' || patch.confidentiality === 'sangat_rahasia';
  }

  const mergedForDisplay: Record<string, unknown> = {
    ...existing,
    ...safePatch,
  };
  if (patch.confidentiality !== undefined) {
    mergedForDisplay.isRestrictedConfidential = updateFields.isRestrictedConfidential;
  }
  updateFields.searchKeywords = buildSearchKeywords(mergedForDisplay as Partial<ArchiveRecord>);

  try {
    await updateDoc(doc(db, 'archives', existing.id), cleanPayload(updateFields));
    await logAudit({
      actor: user,
      action: 'UBAH_ARSIP',
      entityType: 'archives',
      entityId: existing.id,
      summary: auditSummary || `Memperbarui arsip ${existing.letterNumber}`,
      beforeSummary: `${existing.subject} (${existing.lifecycleStatus})`,
      afterSummary: `${String(mergedForDisplay.subject)} (${String(mergedForDisplay.lifecycleStatus)})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `archives/${existing.id}`);
  }
}

export async function saveArchiveDocumentMetadata(
  user: UserAccount,
  docMeta: Omit<ArchiveDocument, 'id' | 'uploadedByUid' | 'uploadedByName' | 'createdAt'>
): Promise<ArchiveDocument> {
  const id = generateDocId('doc');
  const payload = cleanPayload({
    ...docMeta,
    id,
    uploadedByUid: user.uid,
    uploadedByName: clampStr(user.displayName, 120),
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'archive_documents', id), payload);
    await logAudit({
      actor: user,
      action: 'UNGGAH_DOKUMEN',
      entityType: 'archive_documents',
      entityId: id,
      summary: `Mengunggah file ${docMeta.originalName} (${docMeta.docRole})`,
    });
    return payload as unknown as ArchiveDocument;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `archive_documents/${id}`);
  }
}

export async function replaceDocumentWithVersion(params: {
  user: UserAccount;
  archive: ArchiveRecord;
  existingDoc: ArchiveDocument;
  newFile: {
    fileId: string;
    accessKey: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  };
  changeNote: string;
}) {
  const { user, archive, existingDoc, newFile, changeNote } = params;
  const versionId = generateDocId('ver');
  const nextVersion = (existingDoc.version || 1) + 1;

  try {
    const batch = writeBatch(db);
    // Save previous version immutably
    batch.set(
      doc(db, 'document_versions', versionId),
      cleanPayload({
        id: versionId,
        archiveId: archive.id,
        documentId: existingDoc.id,
        version: existingDoc.version || 1,
        fileId: existingDoc.fileId,
        accessKey: existingDoc.accessKey,
        originalName: existingDoc.originalName,
        mimeType: existingDoc.mimeType,
        sizeBytes: existingDoc.sizeBytes,
        sha256: existingDoc.sha256,
        changeNote: clampStr(changeNote || 'Penggantian dokumen baru', 300),
        isRestrictedConfidential: existingDoc.isRestrictedConfidential,
        unitId: existingDoc.unitId,
        uploadedByUid: existingDoc.uploadedByUid,
        uploadedByName: existingDoc.uploadedByName,
        createdAt: serverTimestamp(),
      })
    );

    // Update active archive_document pointer
    batch.update(doc(db, 'archive_documents', existingDoc.id), {
      fileId: newFile.fileId,
      accessKey: newFile.accessKey,
      originalName: clampStr(newFile.originalName, 240),
      mimeType: newFile.mimeType,
      sizeBytes: newFile.sizeBytes,
      sha256: newFile.sha256,
      version: nextVersion,
    });

    await batch.commit();
    await logAudit({
      actor: user,
      action: 'GANTI_VERSI_DOKUMEN',
      entityType: 'archive_documents',
      entityId: existingDoc.id,
      summary: `Memperbarui file ${existingDoc.originalName} ke versi v${nextVersion}: ${changeNote}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `archive_documents/${existingDoc.id}`);
  }
}

export async function fetchDocumentVersions(archiveId: string): Promise<DocumentVersion[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'document_versions'), where('archiveId', '==', archiveId), limit(50))
    );
    return snap.docs
      .map((d) => d.data() as DocumentVersion)
      .sort((a, b) => (b.version || 0) - (a.version || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'document_versions');
  }
}

export async function createDispositionRecord(
  user: UserAccount,
  input: Omit<Disposition, 'id' | 'fromUid' | 'fromName' | 'createdAt' | 'updatedAt'>
): Promise<Disposition> {
  const id = generateDocId('disp');
  const payload = cleanPayload({
    ...input,
    id,
    fromUid: user.uid,
    fromName: clampStr(user.displayName, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'dispositions', id), payload);
    await logAudit({
      actor: user,
      action: 'DISPOSISI_SURAT',
      entityType: 'dispositions',
      entityId: id,
      summary: `Mendisposisikan surat ${input.letterNumber} kepada ${input.toName} (${input.toUnitName})`,
    });
    return payload as unknown as Disposition;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `dispositions/${id}`);
  }
}

export async function submitLetterToSatker(params: {
  sender: UserAccount;
  archive: ArchiveRecord;
  targetUnit: OrganizationalUnit;
  targetUser?: UserDirectoryEntry | null;
  purpose: string;
  dueDate?: string;
  senderName?: string;
  recipientName?: string;
}): Promise<Disposition> {
  const { sender, archive, targetUnit, targetUser, purpose, dueDate, senderName, recipientName } = params;
  const id = generateDocId('sub');
  const toUid = targetUser?.uid || sender.uid;
  const toName =
    (recipientName || '').trim() ||
    targetUser?.displayName ||
    targetUnit.headName ||
    `Kepala ${targetUnit.name}`;
  const fromName = (senderName || '').trim() || sender.displayName;

  const payload = cleanPayload({
    id,
    archiveId: archive.id,
    letterNumber: clampStr(archive.letterNumber || '-', 160),
    letterSubject: clampStr(archive.subject || 'Pengajuan Surat', 400),
    fromUid: sender.uid,
    fromName: clampStr(fromName, 120),
    toUid,
    toName: clampStr(toName, 120),
    toUnitId: targetUnit.id,
    toUnitName: clampStr(`${targetUnit.name} (${targetUnit.code})`, 180),
    instruction: clampStr(purpose, 1000),
    dispositionDate: todayJakartaIso(),
    dueDate: dueDate || undefined,
    status: 'menunggu' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'dispositions', id), payload);
    await logAudit({
      actor: sender,
      action: 'AJUKAN_SURAT_SATKER',
      entityType: 'dispositions',
      entityId: id,
      summary: `Mengajukan surat ${archive.letterNumber} ke ${targetUnit.code} (${targetUnit.name}) — ${purpose.slice(0, 140)}`,
    });
    return payload as unknown as Disposition;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `dispositions/${id}`);
  }
}

export async function updateDispositionStatus(
  user: UserAccount,
  disp: Disposition,
  status: Disposition['status'],
  followUpNotes: string
) {
  try {
    await updateDoc(doc(db, 'dispositions', disp.id), {
      status,
      followUpNotes: clampStr(followUpNotes, 1000),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actor: user,
      action: 'UPDATE_DISPOSISI',
      entityType: 'dispositions',
      entityId: disp.id,
      summary: `Status disposisi ${disp.letterNumber} diubah menjadi ${status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispositions/${disp.id}`);
  }
}

export async function permanentDeleteArchive(user: UserAccount, archive: ArchiveRecord) {
  try {
    await deleteDoc(doc(db, 'archives', archive.id));
    await logAudit({
      actor: user,
      action: 'HAPUS_PERMANEN',
      entityType: 'archives',
      entityId: archive.id,
      summary: `Menghapus permanen arsip ${archive.letterNumber} (${archive.archiveUid})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `archives/${archive.id}`);
  }
}

export async function seedDemoSampleArchives(
  user: UserAccount,
  units: OrganizationalUnit[],
  letterTypes: LetterType[],
  classifications: ClassificationCode[]
) {
  const unitSek = units[0] || { id: 'unit_sekretariat', name: 'Sekretariat Pusat' };
  const unitMad = units[2] || unitSek;
  const unitKeu = units[3] || unitSek;
  const ltUnd = letterTypes.find((t) => t.name.includes('Undangan')) || letterTypes[0];
  const ltSk = letterTypes.find((t) => t.name.includes('Keputusan')) || letterTypes[0];
  const ltEd = letterTypes.find((t) => t.name.includes('Edaran')) || letterTypes[0];
  const ltPrm = letterTypes.find((t) => t.name.includes('Permohonan')) || letterTypes[0];
  const clsB = classifications[1] || classifications[0];
  const clsA = classifications[0];

  const today = todayJakartaIso();
  const year = Number(today.slice(0, 4)) || 2026;
  const month = Number(today.slice(5, 7)) || 12;

  const samples: Array<Omit<ArchiveRecord, 'id' | 'archiveUid' | 'isRestrictedConfidential' | 'createdByUid' | 'createdByName' | 'updatedByUid' | 'updatedByName' | 'createdAt' | 'updatedAt'>> = [
    {
      direction: 'incoming',
      agendaNumber: `AGD-M/${year}/001`,
      letterNumber: `421.3/118/DISDIK/${year}`,
      letterDate: `${year}-${String(month).padStart(2, '0')}-03`,
      receivedOrSentDate: `${year}-${String(month).padStart(2, '0')}-04`,
      senderName: 'Drs. H. Ahmad Fauzi, M.Pd',
      senderInstitution: 'Dinas Pendidikan & Kebudayaan Kabupaten',
      recipientName: 'Pengasuh / Pimpinan Pondok Pesantren Darul Lughah Wal Karomah',
      recipientInstitution: unitSek.name,
      subject: '[DEMO] Undangan Rapat Koordinasi Akreditasi Madrasah & Kurikulum Merdeka',
      letterTypeId: ltUnd.id,
      letterTypeName: ltUnd.name,
      classificationCode: clsB.code,
      classificationName: clsB.name,
      unitId: unitMad.id,
      unitName: unitMad.name,
      year,
      month,
      priority: 'penting',
      confidentiality: 'biasa',
      followUpStatus: 'belum',
      archiveStatus: 'belum_diarsipkan',
      lifecycleStatus: 'aktif',
      physicalLocation: 'Rak A-01 · Ordner Masuk 2026',
      notes: 'Data demonstrasi untuk pengujian disposisi dan tindak lanjut surat masuk.',
      tags: ['demo', 'akreditasi', 'kurikulum'],
      isFavorite: true,
      isDemoData: true,
    },
    {
      direction: 'outgoing',
      agendaNumber: `AGD-K/${year}/001`,
      letterNumber: `001/PP.DLWK/B-01/XII/${year}`,
      letterDate: `${year}-${String(month).padStart(2, '0')}-05`,
      receivedOrSentDate: `${year}-${String(month).padStart(2, '0')}-05`,
      recipientName: 'Seluruh Kepala Madrasah & Pengurus Asrama',
      recipientInstitution: 'Internal Pondok Pesantren Darul Lughah Wal Karomah',
      signerName: 'Pengasuh Pondok Pesantren',
      deliveryMethod: 'Kurir Internal & WhatsApp Resmi',
      deliveryStatus: 'terkirim',
      subject: '[DEMO] Surat Edaran Jadwal Ujian Akhir Semester Ganjil & Libur Santri',
      letterTypeId: ltEd.id,
      letterTypeName: ltEd.name,
      classificationCode: clsB.code,
      classificationName: clsB.name,
      unitId: unitSek.id,
      unitName: unitSek.name,
      year,
      month,
      priority: 'segera',
      confidentiality: 'biasa',
      followUpStatus: 'selesai',
      archiveStatus: 'diarsipkan',
      lifecycleStatus: 'aktif',
      physicalLocation: 'Lemari B-02 · Map Edaran',
      notes: 'Contoh surat keluar resmi yang sudah terarsip.',
      tags: ['demo', 'ujian', 'santri'],
      isFavorite: false,
      isDemoData: true,
    },
    {
      direction: 'outgoing',
      agendaNumber: `AGD-K/${year}/002`,
      letterNumber: `002/PP.DLWK/F-01/XII/${year}`,
      letterDate: `${year}-${String(month).padStart(2, '0')}-08`,
      receivedOrSentDate: `${year}-${String(month).padStart(2, '0')}-08`,
      recipientName: 'Panitia Pengangkatan Pengurus Baru',
      recipientInstitution: 'Pondok Pesantren Darul Lughah Wal Karomah',
      signerName: 'Ketua Dewan Pembina Yayasan',
      deliveryMethod: 'Serah Terima Langsung',
      deliveryStatus: 'diterima_tujuan',
      subject: '[DEMO] Surat Keputusan Pengangkatan Kepala Tata Usaha & Tim Kearsipan',
      letterTypeId: ltSk.id,
      letterTypeName: ltSk.name,
      classificationCode: clsA.code,
      classificationName: clsA.name,
      unitId: unitSek.id,
      unitName: unitSek.name,
      year,
      month,
      priority: 'penting',
      confidentiality: 'terbatas',
      followUpStatus: 'selesai',
      archiveStatus: 'diarsipkan',
      lifecycleStatus: 'permanen',
      physicalLocation: 'Brankas Arsip Vital · Laci 01',
      notes: 'Contoh arsip bernilai permanen (SK kelembagaan).',
      tags: ['demo', 'sk', 'permanen'],
      isFavorite: true,
      isDemoData: true,
    },
    {
      direction: 'incoming',
      agendaNumber: `AGD-M/${year}/002`,
      letterNumber: `089/BM-SYARIAH/XI/${year}`,
      letterDate: `${year}-${String(month).padStart(2, '0')}-10`,
      receivedOrSentDate: `${year}-${String(month).padStart(2, '0')}-11`,
      senderName: 'Branch Manager',
      senderInstitution: 'Bank Syariah Mitra Umat',
      recipientName: 'Biro Keuangan Yayasan',
      recipientInstitution: unitKeu.name,
      subject: '[DEMO] Permohonan Audiensi Program Tabungan Pendidikan & Beasiswa Santri',
      letterTypeId: ltPrm.id,
      letterTypeName: ltPrm.name,
      classificationCode: clsA.code,
      classificationName: clsA.name,
      unitId: unitKeu.id,
      unitName: unitKeu.name,
      year,
      month,
      priority: 'biasa',
      confidentiality: 'biasa',
      followUpStatus: 'proses',
      archiveStatus: 'diarsipkan',
      lifecycleStatus: 'aktif',
      physicalLocation: 'Rak C-01 · Keuangan',
      notes: 'Contoh surat masuk dalam proses tindak lanjut.',
      tags: ['demo', 'beasiswa', 'keuangan'],
      isFavorite: false,
      isDemoData: true,
    },
  ];

  for (const s of samples) {
    await createArchiveRecord(user, s);
  }
}

export async function purgeDemoArchives(user: UserAccount, demoArchives: ArchiveRecord[]) {
  if (user.role !== 'super_admin' && user.role !== 'admin_persuratan') {
    throw new Error('Hanya Administrator yang dapat membersihkan data demonstrasi.');
  }
  for (const item of demoArchives) {
    if (!item.isDemoData) continue;
    await updateDoc(doc(db, 'archives', item.id), {
      lifecycleStatus: 'sampah',
      deleteReason: 'Pembersihan data demonstrasi sebelum produksi',
      updatedByUid: user.uid,
      updatedByName: user.displayName,
      updatedAt: serverTimestamp(),
    });
    if (user.role === 'super_admin') {
      await deleteDoc(doc(db, 'archives', item.id));
    }
  }
  await logAudit({
    actor: user,
    action: 'BERSIHKAN_DEMO',
    entityType: 'archives',
    entityId: 'demo_batch',
    summary: `Membersihkan ${demoArchives.length} data demonstrasi`,
  });
}

export async function updateSystemSettings(user: UserAccount, settings: SystemSettings) {
  try {
    await setDoc(
      doc(db, 'system_settings', 'main'),
      cleanPayload({
        ...settings,
        id: 'main',
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      })
    );
    await logAudit({
      actor: user,
      action: 'UBAH_PENGATURAN',
      entityType: 'system_settings',
      entityId: 'main',
      summary: `Memperbarui pengaturan lembaga (${settings.institutionName})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'system_settings/main');
  }
}

export async function saveBackupHistoryRecord(
  user: UserAccount,
  entry: Omit<BackupHistoryEntry, 'id' | 'createdByUid' | 'createdByName' | 'createdAt'>
) {
  const id = generateDocId('bkp');
  try {
    await setDoc(
      doc(db, 'backup_history', id),
      cleanPayload({
        ...entry,
        id,
        createdByUid: user.uid,
        createdByName: clampStr(user.displayName, 120),
        createdAt: serverTimestamp(),
      })
    );
    await logAudit({
      actor: user,
      action: entry.type === 'pre_restore' ? 'BACKUP_PRA_RESTORE' : 'BACKUP_MANUAL',
      entityType: 'backup_history',
      entityId: id,
      summary: `Backup ${entry.type} (${entry.recordCount} data, ${entry.fileCount} dokumen) — ${entry.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backup_history/${id}`);
  }
}
