import type { OrganizationalUnit } from '../types/simarsip';

export const PPDWK_OFFICIAL_IDENTITY = {
  regulationTitle: 'Peraturan Kepala Pesantren Nomor 02 Tahun 2025',
  regulationSubtitle: 'Tentang Pedoman Administrasi Pondok Pesantren Darul Lughah Wal Karomah',
  regulationIssuedDate: '25 Desember 2025',
  regulationCity: 'Kraksaan',
  institutionName: 'Pondok Pesantren Darul Lughah Wal Karomah',
  institutionShortName: 'PP DWK',
  arabicName: 'المعهد الإسلامي دار اللغة والكرامة',
  kopIndonesian: 'PONPES DARUL LUGHAH WAL KAROMAH',
  kopRegion: 'Sidomukti Kraksaan Probolinggo',
  address: 'Jl. Mayjend Panjaitan No. 12, Sidomukti, Kraksaan, Probolinggo, JATIM',
  phone: '(0335) 841740, 844391',
  kopAddressLine:
    'Alamat : Jl.Mayjend Panjaitan No.12 Telp. (0335) 841740, 844391 Sidomukti, Kraksaan, Probolinggo, JATIM',
  kepalaPesantren: 'K. M. Zaini Ali Wafa, S.Hi.',
  kepalaPesantrenTitle: 'Kepala Pesantren',
  paperStandard: 'Folio / F4 70 gr warna putih',
  fontStandard: 'Times New Roman 12 pt, spasi 1,5',
  kopStandard: 'Kop hijau tua, lambang kiri atas ukuran 3 × 3 cm',
  officialNumberingPattern: '{NO}/{UNIT}/{OBJEK}-{PERIHAL}/{ROMAWI}/{TAHUN}',
  retentionYearsManual: 3,
  digitalFolderRoot: 'Local Disk (E)\\Pengarsipan {Tahun}',
};

export interface OfficialSatkerItem {
  id: string;
  code: string;
  name: string;
  level: OrganizationalUnit['level'];
  category: string;
}

/**
 * 26 Satuan Kerja (Satker) Resmi + Kepanitiaan
 * Sumber: BAB II Pasal 4 ayat 3 huruf d & BAB IV Pasal 20 ayat 4
 */
export const PPDWK_SATKER_LIST: OfficialSatkerItem[] = [
  { id: 'unit_pp_dwk', code: 'PP.DWK', name: 'Pondok Pesantren (Kepala Pesantren)', level: 'lainnya', category: 'Pimpinan Pusat' },
  { id: 'unit_sk_dwk', code: 'SK.DWK', name: 'Sekretaris', level: 'sekretariat', category: 'Sekretariat' },
  { id: 'unit_bd_dwk', code: 'BD.DWK', name: 'Bendahara', level: 'biro', category: 'Keuangan' },
  { id: 'unit_pm_dwk', code: 'PM.DWK', name: 'Perencanaan dan Penjamin Mutu', level: 'bidang', category: 'Penjamin Mutu' },
  { id: 'unit_bp_dwk', code: 'BP.DWK', name: 'Biro Pendidikan', level: 'biro', category: 'Biro' },
  { id: 'unit_bk_dwk', code: 'BK.DWK', name: 'Biro Kepesantrenan', level: 'biro', category: 'Biro' },
  { id: 'unit_bu_dwk', code: 'BU.DWK', name: 'Biro Umum', level: 'biro', category: 'Biro' },
  { id: 'unit_uu_dwk', code: 'UU.DWK', name: 'Unit Usaha', level: 'divisi', category: 'Unit Usaha' },
  { id: 'unit_p2_dwk', code: 'P2.DWK', name: 'P2KP', level: 'divisi', category: 'Badan / Lembaga' },
  { id: 'unit_ra_dwk', code: 'RA.DWK', name: 'Raudhatul Athfal', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_mi_dwk', code: 'MI.DWK', name: 'Madrasah Ibtidaiyah', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_smp_dwk', code: 'SMP.DWK', name: 'Sekolah Menengah Pertama', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_mts_dwk', code: 'MTs.DWK', name: 'Madrasah Tsanawiyah', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_smk_dwk', code: 'SMK.DWK', name: 'Sekolah Menengah Kejuruan', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_ma_dwk', code: 'MA.DWK', name: 'Madrasah Aliyah', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_maly_dwk', code: 'MALY.DWK', name: "Ma'had Aly", level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_md_dwk', code: 'MD.DWK', name: 'Madin Putra', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_mdn_dwk', code: 'MDN.DWK', name: 'Madin Putri', level: 'unit_pendidikan', category: 'Pendidikan' },
  { id: 'unit_pw2_dwk', code: 'PW.2.DWK', name: 'PP DWK 2', level: 'lainnya', category: 'Wilayah' },
  { id: 'unit_pw3_dwk', code: 'PW.3.DWK', name: 'PP DWK 3', level: 'lainnya', category: 'Wilayah' },
  { id: 'unit_lpba_dwk', code: 'LPBA.DWK', name: 'Lembaga Pengembangan Bahasa Asing', level: 'divisi', category: 'Badan / Lembaga' },
  { id: 'unit_lpq_dwk', code: 'LPQ.DWK', name: "Lembaga Pembinaan Al-Qur'an", level: 'divisi', category: 'Badan / Lembaga' },
  { id: 'unit_ltql_dwk', code: 'LTQL.DWK', name: "Lembaga Tahfidzul Qur'an Putra", level: 'divisi', category: 'Badan / Lembaga' },
  { id: 'unit_ltqp_dwk', code: 'LTQP.DWK', name: "Lembaga Tahfidzul Qur'an Putri", level: 'divisi', category: 'Badan / Lembaga' },
  { id: 'unit_bs_dwk', code: 'BS.DWK', name: 'Bank Sampah', level: 'divisi', category: 'Banom / Ekstra' },
  { id: 'unit_sh_dwk', code: 'SH.DWK', name: 'Pencak Silat Suci Hati', level: 'divisi', category: 'Banom / Ekstra' },
];

export const PPDWK_OBJECT_CODES: Array<{
  code: 'A' | 'B';
  label: string;
  description: string;
  envelopeRule: string;
}> = [
  {
    code: 'A',
    label: 'A — Internal',
    description: 'Ditujukan kepada pengurus atau lembaga di bawah naungan yayasan DWK.',
    envelopeRule: 'Tanpa amplop (Pasal 4 ayat 4 huruf d).',
  },
  {
    code: 'B',
    label: 'B — Eksternal',
    description: 'Ditujukan kepada instansi atau pihak di luar yayasan DWK.',
    envelopeRule: 'Wajib menggunakan amplop ber-kop, diawali "Kepada" tanpa "Yth" (Pasal 4 ayat 4 huruf e–h).',
  },
];

export const PPDWK_PERIHAL_CODES: Array<{
  code: '01' | '02' | '03';
  label: string;
  description: string;
}> = [
  { code: '01', label: '01 — Surat Undangan', description: 'Khusus surat undangan kegiatan atau rapat.' },
  { code: '02', label: '02 — Surat Keputusan', description: 'Khusus Surat Keputusan (SK) yang bersifat statuter/mengikat.' },
  { code: '03', label: '03 — Surat Lainnya', description: 'Pemberitahuan, pengantar, pernyataan, tugas, keterangan, izin, rekomendasi, dll.' },
];

export interface OfficialLetterTypeItem {
  id: string;
  code: string;
  name: string;
  group: 'statuter' | 'non_statuter';
  perihalCode: '01' | '02' | '03';
  description: string;
}

/**
 * Jenis Surat Resmi sesuai BAB II Pasal 1–2 dan BAB V–IX
 */
export const PPDWK_LETTER_TYPES: OfficialLetterTypeItem[] = [
  { id: 'lt_undangan', code: 'UND', name: 'Surat Undangan', group: 'non_statuter', perihalCode: '01', description: 'Undangan rapat atau kegiatan resmi.' },
  { id: 'lt_keputusan', code: 'SK', name: 'Surat Keputusan', group: 'statuter', perihalCode: '02', description: 'Keputusan pimpinan bersifat mengatur & mengikat (kepegawaian/kepanitiaan).' },
  { id: 'lt_instruksi', code: 'INS', name: 'Surat Instruksi', group: 'statuter', perihalCode: '03', description: 'Perintah pimpinan tentang tata cara pelaksanaan kebijakan.' },
  { id: 'lt_pemberitahuan', code: 'PMB', name: 'Surat Pemberitahuan', group: 'non_statuter', perihalCode: '03', description: 'Penyampaian informasi resmi pesantren.' },
  { id: 'lt_pengantar', code: 'PNG', name: 'Surat Pengantar', group: 'non_statuter', perihalCode: '03', description: 'Pengantar berkas atau dokumen resmi.' },
  { id: 'lt_pernyataan', code: 'PRY', name: 'Surat Pernyataan', group: 'non_statuter', perihalCode: '03', description: 'Pernyataan resmi lembaga atau perorangan.' },
  { id: 'lt_edaran', code: 'SE', name: 'Surat Edaran', group: 'non_statuter', perihalCode: '03', description: 'Edaran resmi untuk lingkungan pesantren/wali santri.' },
  { id: 'lt_permohonan', code: 'PRM', name: 'Surat Permohonan', group: 'non_statuter', perihalCode: '03', description: 'Permohonan kegiatan, kunjungan (H-7), bantuan, atau kerja sama.' },
  { id: 'lt_tugas', code: 'ST', name: 'Surat Tugas', group: 'non_statuter', perihalCode: '03', description: 'Penugasan personel (pengajuan maks. H-2 + lampiran undangan).' },
  { id: 'lt_keterangan', code: 'SKT', name: 'Surat Keterangan', group: 'non_statuter', perihalCode: '03', description: 'Keterangan resmi santri, alumni, atau pegawai.' },
  { id: 'lt_izin_santri', code: 'IZN', name: 'Surat Izin Santri', group: 'non_statuter', perihalCode: '03', description: 'Izin bepergian tidak bermalam, bermalam, atau pulang sakit.' },
  { id: 'lt_rekomendasi', code: 'REK', name: 'Surat Rekomendasi Kegiatan', group: 'non_statuter', perihalCode: '03', description: 'Rekomendasi kegiatan (pengajuan maks. H-3 ke Sekretariat).' },
  { id: 'lt_berhenti', code: 'SBH', name: 'Surat Berhenti Santri', group: 'non_statuter', perihalCode: '03', description: 'Selesai studi/berhenti mondok (tanda tangan Pengasuh & Kepala Pesantren).' },
  { id: 'lt_pengembalian', code: 'SPB', name: 'Surat Pengembalian Pembinaan', group: 'non_statuter', perihalCode: '03', description: 'Berdasarkan keputusan rapat Dewan Masyayikh.' },
  { id: 'lt_ralat', code: 'RLT', name: 'Surat Ralat / Pembetulan', group: 'non_statuter', perihalCode: '03', description: 'Koreksi atas surat keluar yang sudah ditandatangani & dikirim.' },
  { id: 'lt_notulensi', code: 'NOT', name: 'Notulensi Rapat', group: 'non_statuter', perihalCode: '03', description: 'Dilengkapi undangan & daftar hadir (Pasal 26–31).' },
  { id: 'lt_peraturan', code: 'PR', name: 'Peraturan Pesantren', group: 'statuter', perihalCode: '02', description: 'Produk hukum hasil harmonisasi Bagian Administrasi & Regulasi.' },
  { id: 'lt_peminjaman', code: 'PMJ', name: 'Surat Peminjaman', group: 'non_statuter', perihalCode: '03', description: 'Peminjaman sarana atau inventaris pesantren.' },
  { id: 'lt_perjanjian', code: 'SPK', name: 'Surat Perjanjian', group: 'non_statuter', perihalCode: '03', description: 'Kesepakatan kerja sama atau perjanjian tertulis.' },
  { id: 'lt_berita_acara', code: 'BA', name: 'Berita Acara', group: 'non_statuter', perihalCode: '03', description: 'Berita acara kegiatan, serah terima, atau pemusnahan arsip.' },
  { id: 'lt_lainnya', code: 'SL', name: 'Surat Lainnya', group: 'non_statuter', perihalCode: '03', description: 'Naskah dinas atau surat lainnya.' },
];

/**
 * Klasifikasi Arsip Resmi dengan retensi standar 3 tahun (Pasal 13 ayat 3 huruf f)
 */
export const PPDWK_CLASSIFICATIONS: Array<{
  id: string;
  code: string;
  name: string;
  activeYears: number;
  inactiveYears: number;
  finalAction: 'permanen' | 'musnah' | 'tinjau';
  description: string;
}> = [
  {
    id: 'cls_a01',
    code: 'A-01',
    name: 'Naskah Surat Umum & Sekretariat',
    activeYears: 3,
    inactiveYears: 0,
    finalAction: 'tinjau',
    description: 'Masa simpan arsip manual 3 tahun (Pasal 13 ayat 3 huruf f). Ditinjau bersama Sekretaris.',
  },
  {
    id: 'cls_b01',
    code: 'B-01',
    name: 'Pendidikan, Kurikulum & Kepesantrenan',
    activeYears: 3,
    inactiveYears: 0,
    finalAction: 'tinjau',
    description: 'Arsip pendidikan & kegiatan santri. Arsip bernilai guna ditetapkan sebagai Arsip Penting.',
  },
  {
    id: 'cls_c01',
    code: 'C-01',
    name: 'Kepegawaian, Pengurus & Data Santri/Asatidz',
    activeYears: 3,
    inactiveYears: 7,
    finalAction: 'permanen',
    description: 'Disimpan dalam folder khusus; ditetapkan sebagai Arsip Penting/Permanen.',
  },
  {
    id: 'cls_d01',
    code: 'D-01',
    name: 'Keuangan, Wakaf & Administrasi Sarana',
    activeYears: 3,
    inactiveYears: 2,
    finalAction: 'tinjau',
    description: 'Buku pengadaan, induk inventaris, mutasi, dan penghapusan sarana (BAB IV).',
  },
  {
    id: 'cls_e01',
    code: 'E-01',
    name: 'Humas, Kunjungan & Kerja Sama',
    activeYears: 3,
    inactiveYears: 0,
    finalAction: 'musnah',
    description: 'Surat kunjungan (H-7), audiensi, dan korespondensi eksternal rutin.',
  },
  {
    id: 'cls_f01',
    code: 'F-01',
    name: 'Legalitas, SK & Peraturan Pesantren',
    activeYears: 10,
    inactiveYears: 20,
    finalAction: 'permanen',
    description: 'Produk hukum statuter: SK Kepala Pesantren, Peraturan Pesantren, Notulensi Kebijakan.',
  },
  {
    id: 'cls_g01',
    code: 'G-01',
    name: 'Arsip Rahasia / Pribadi',
    activeYears: 3,
    inactiveYears: 0,
    finalAction: 'musnah',
    description: 'Wajib disimpan terpisah; setelah masa simpan 3 tahun habis wajib dimusnahkan (Pasal 13 ayat 3 huruf i).',
  },
];

/**
 * Kode Jenis Barang Inventaris Sarana (BAB IV Pasal 20 ayat 5)
 */
export const PPDWK_INVENTORY_TYPES: Array<{ code: string; name: string }> = [
  { code: 'A', name: 'Tanah' },
  { code: 'B', name: 'Bangunan' },
  { code: 'C', name: 'Peralatan dan Mesin' },
  { code: 'D', name: 'Perabot dan Perlengkapan' },
  { code: 'E', name: 'Buku dan Bahan Perpustakaan' },
  { code: 'F', name: 'Aset Tetap Lainnya' },
  { code: 'G', name: 'Aset Tidak Berwujud' },
  { code: 'H', name: 'Barang Habis Pakai' },
];

/**
 * Kode Area Lokasi Inventaris Sarana (BAB IV Pasal 20 ayat 6)
 */
export const PPDWK_INVENTORY_AREAS: Array<{ code: string; name: string }> = [
  { code: '1', name: 'Kantor Pusat Pesantren' },
  { code: '2', name: 'Asrama Putra' },
  { code: '3', name: 'Asrama Putri' },
  { code: '4', name: 'Gedung Pendidikan' },
  { code: '5', name: 'Gedung Perkantoran' },
  { code: '6', name: 'Masjid' },
  { code: '7', name: 'Perpustakaan' },
  { code: '8', name: 'Unit Usaha' },
  { code: '9', name: 'Sarana Umum' },
  { code: '10', name: 'Area Lainnya' },
];

export const PPDWK_KABAG_CHECKLIST = [
  'Ukuran kertas Folio/F4 70 gr warna putih dengan kop hijau tua & lambang kiri atas 3×3 cm.',
  'Font Times New Roman 12 pt, spasi 1,5, penulisan kata "Nomor" dan "Lampiran" tidak disingkat.',
  'Format nomor 5 bagian: {NO}/{SATKER}/{OBJEK}-{PERIHAL}/{ROMAWI}/{TAHUN} (3 digit, reset awal tahun).',
  'Lampiran diisi "-o-" jika tidak ada, "lembar" (1 jenis), atau "bendel" (>1 jenis / proposal).',
  'Pembukaan & penutup salam dicetak miring & tebal; "Di" + 7 ketukan + "Tempat" tebal & bergaris bawah.',
  'Kaki surat tertulis "Kraksaan, [tgl] [bulan] [tahun]", jabatan diawali kapital & diakhiri koma.',
  'Stempel diletakkan di kiri tanda tangan (maks. menutupi 1/3 tanda tangan).',
  'Surat internal (A) tanpa amplop; surat eksternal (B) wajib amplop ber-kop ("Kepada" tanpa "Yth").',
];

export interface SopSectionItem {
  id: string;
  bab: string;
  pasal: string;
  title: string;
  deadlineBadge?: string;
  summary: string;
  points: string[];
}

export const PPDWK_SOP_SECTIONS: SopSectionItem[] = [
  {
    id: 'sop_surat_masuk',
    bab: 'BAB II & III',
    pasal: 'Pasal 6 & 9',
    title: 'Alur Penerimaan & Pengendalian Surat Masuk',
    summary: 'Azas satu pintu melalui staf administrasi atau Kepala Tata Usaha (KA. TU).',
    points: [
      'Surat fisik diterima dalam kondisi utuh & tertutup; surat rahasia hanya boleh dibuka oleh pejabat berwenang.',
      'Dicatat minimal memuat: Nomor Agenda, Tanggal Diterima, Asal Surat, Nomor & Tanggal Surat, Perihal, dan Unit Tujuan.',
      'Disortir berdasarkan 3 sifat urgensi: Surat Biasa, Surat Penting, dan Surat Sangat Penting / Rahasia.',
      'Didisposisikan kepada pimpinan untuk instruksi tindak lanjut, lalu didistribusikan dan dipindai (PDF untuk naskah kertas, JPG untuk media lain).',
    ],
  },
  {
    id: 'sop_surat_keluar',
    bab: 'BAB II & III',
    pasal: 'Pasal 5, 7 & 10',
    title: 'Pemeriksaan, Paraf & Pengendalian Surat Keluar',
    summary: 'Wajib lolos cek Kabag Administrasi & Regulasi sebelum ditandatangani & distempel.',
    points: [
      'Setiap draf surat keluar diperiksa format, penomoran, kebahasaan, dan substansinya oleh Kabag Administrasi dan Regulasi.',
      'Surat yang dinyatakan benar diberi paraf persetujuan sebelum ditandatangani pejabat berwenang dan dibubuhi stempel.',
      'Surat keluar yang sudah ditandatangani dan dikirim TIDAK BOLEH diubah. Perbaikan wajib menggunakan Surat Ralat / Pembetulan.',
      'Distribusi dilengkapi Bukti Penerimaan Surat (objek tunggal / tabel jamak; untuk undangan disertai kolom kehadiran √, x, atau -).',
    ],
  },
  {
    id: 'sop_arsip',
    bab: 'BAB III',
    pasal: 'Pasal 12–14',
    title: 'Kearsipan Manual, Retensi 3 Tahun & Struktur Folder Digital',
    deadlineBadge: 'Retensi 3 Tahun',
    summary: 'Setiap naskah wajib memiliki arsip manual (jika dicetak) dan arsip digital.',
    points: [
      'Arsip persuratan disimpan dalam mobile file, sedangkan data santri/asatidz & peraturan disimpan dalam folder seragam ber-guide.',
      'Masa simpan arsip manual ditetapkan selama 3 (tiga) tahun sejak tahun arsip.',
      'Setelah 3 tahun diperiksa bersama Sekretaris: dimusnahkan (wajib bagi arsip rahasia habis masa simpan) atau ditetapkan sebagai "Arsip Penting" (Permanen).',
      'Struktur folder digital resmi: Local Disk (E)\\Pengarsipan {Tahun}\\Naskah Masuk dan Naskah Keluar.',
    ],
  },
  {
    id: 'sop_sk',
    bab: 'BAB V',
    pasal: 'Pasal 24',
    title: 'Penerbitan Surat Keputusan (SK) Kepegawaian & Kepanitiaan',
    summary: 'SK bersifat mengikat; ditandatangani sesuai kewenangan struktural.',
    points: [
      'SK Kepala Pesantren diterbitkan oleh Pengasuh; SK Wakil Kepala, Sekretaris, Kabag, Biro, Bidang & Banom oleh Kepala Pesantren.',
      'SK Pegawai Tetap/Tidak Tetap: usulan Madrasah/Sekolah -> verifikasi Biro Pendidikan -> disposisi Kepala Pesantren -> Sekretaris -> Kabag Kepegawaian -> disahkan Kepala Pesantren.',
      'SK Kepanitiaan strategis (PSB, HARLAH, HSN, PHBI) ditandatangani Kepala Pesantren; tim teknis oleh Sekretaris; panitia di bawah Biro/Banom/Lembaga oleh pimpinannya.',
      'Wajib memuat dasar penerbitan, susunan lengkap, masa kerja, dan tembusan (Bendahara, Biro Pendidikan, Kepala Unit).',
    ],
  },
  {
    id: 'sop_notulensi',
    bab: 'BAB VI',
    pasal: 'Pasal 25–31',
    title: 'Keputusan Rapat & Notulensi Resmi',
    summary: 'Setiap keputusan rapat wajib dilaporkan kepada Kepala Pesantren dan didokumentasikan tertulis.',
    points: [
      'Notulensi wajib ditandatangani oleh Pimpinan Rapat dan Notulis.',
      'Penyebaran notulensi wajib dilengkapi lampiran: (1) Surat Undangan Rapat, dan (2) Daftar Hadir Peserta.',
      '8 unsur wajib notulensi: nama/tema rapat, hari & tanggal, waktu, tempat, susunan acara, peserta hadir, pokok pembahasan, keputusan/kesepakatan.',
    ],
  },
  {
    id: 'sop_berhenti',
    bab: 'BAB VI (Lanjutan)',
    pasal: 'Pasal 32–34',
    title: 'Surat Berhenti & Pengembalian Pembinaan Santri',
    summary: 'Dasar resmi perubahan status santri dalam administrasi pesantren.',
    points: [
      'Surat Berhenti (selesai studi/berhenti): isi blanko bebas tanggungan -> terbit dari Sekretariat -> tanda tangan Pengasuh & Kepala Pesantren -> stempel di Sekretariat.',
      'Pengembalian Pembinaan (pelanggaran berat): permohonan resmi Dewan Masyayikh (identitas santri, jenis pelanggaran, dasar keputusan, rekomendasi) -> disahkan Kepala Pesantren & Pengasuh.',
    ],
  },
  {
    id: 'sop_izin_rekomendasi',
    bab: 'BAB VII',
    pasal: 'Pasal 35–39',
    title: 'Izin Santri, Rekomendasi Kegiatan & Penerimaan Kunjungan',
    deadlineBadge: 'H-3 & H-7',
    summary: 'Perhatikan batas waktu pengajuan surat ke Sekretariat sebelum hari pelaksanaan.',
    points: [
      'Surat Rekomendasi Kegiatan: wajib masuk Sekretariat paling lambat H-3 sebelum kegiatan (Lembaga Pendidikan diketahui Biro Pendidikan; Wilayah Putra/Putri melalui Biro Kepesantrenan; DWK 2/3 diketahui Pemangku Wilayah).',
      'Surat Permohonan Kunjungan / Tamu: wajib masuk Sekretariat paling lambat H-7 sebelum kegiatan; ditindaklanjuti Humas setelah disposisi Kepala Pesantren.',
      'Surat Izin Santri (tidak bermalam, bermalam, pulang sakit): diterbitkan Staf Keamanan, ditandatangani Kabid Keamanan & Ketertiban serta Pengasuh (izin sakit wajib rekomendasi petugas kesehatan).',
    ],
  },
  {
    id: 'sop_tugas',
    bab: 'BAB VIII',
    pasal: 'Pasal 40–43',
    title: 'Pengajuan & Pengarsipan Surat Tugas',
    deadlineBadge: 'H-2',
    summary: 'Surat tugas diajukan kepada Kepala Pesantren melalui Sekretariat.',
    points: [
      'Surat permohonan wajib diterima Sekretariat paling lambat H-2 sebelum pelaksanaan atau pemberangkatan.',
      'Wajib melampirkan surat undangan atau surat permohonan dari panitia / penyelenggara kegiatan.',
      'Hanya berlaku untuk kegiatan, waktu, dan personel yang tercantum; tidak berlaku setelah masa tugas berakhir.',
    ],
  },
  {
    id: 'sop_peraturan',
    bab: 'BAB IX',
    pasal: 'Pasal 44–49',
    title: 'Penyusunan Peraturan Pesantren',
    summary: 'Wajib melalui proses administrasi, legal drafting, dan harmonisasi regulasi.',
    points: [
      'Rancangan Peraturan (RP) diajukan tertulis oleh Biro/Sekretariat (atau Bidang/Banom/Lembaga melalui Kepala Biro) kepada Bagian Administrasi & Regulasi.',
      'Tahapan: pengajuan -> legal drafting -> harmonisasi & konsultasi bersama unit terkait & pimpinan -> pengesahan Kepala Pesantren -> dicantumkan dalam Kompilasi Pesantren.',
    ],
  },
];
