import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ArchiveRecord, Disposition, SystemSettings } from '../types/simarsip';
import {
  ARCHIVE_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  FOLLOWUP_LABELS,
  LIFECYCLE_LABELS,
  PRIORITY_LABELS,
  DISPOSITION_STATUS_LABELS,
} from '../types/simarsip';
import { formatTanggalIndonesia, formatTanggalPendek } from './utils';
import { PPDWK_OFFICIAL_IDENTITY } from '../data/ppdwkRegulation';

export function exportArchivesToExcel(
  records: ArchiveRecord[],
  filenamePrefix = 'SIMARSIP_Register_Surat',
  format: 'xlsx' | 'csv' = 'xlsx'
) {
  const rows = records.map((r, index) => ({
    No: index + 1,
    'ID Arsip': r.archiveUid,
    Kategori: r.direction === 'incoming' ? 'Surat Masuk' : 'Surat Keluar',
    'Nomor Agenda': r.agendaNumber,
    'Nomor Surat': r.letterNumber,
    'Tanggal Surat': r.letterDate,
    'Tanggal Terima/Kirim': r.receivedOrSentDate || '-',
    Perihal: r.subject,
    Pengirim: r.direction === 'incoming' ? `${r.senderName || ''} (${r.senderInstitution || ''})` : '-',
    'Penerima / Tujuan':
      r.direction === 'outgoing' ? `${r.recipientName || ''} (${r.recipientInstitution || ''})` : '-',
    'Jenis Surat': r.letterTypeName,
    'Kode Klasifikasi': r.classificationCode,
    'Unit Kerja': r.unitName,
    Kepentingan: PRIORITY_LABELS[r.priority],
    Kerahasiaan: CONFIDENTIALITY_LABELS[r.confidentiality],
    'Tindak Lanjut': FOLLOWUP_LABELS[r.followUpStatus],
    'Status Arsip': ARCHIVE_STATUS_LABELS[r.archiveStatus],
    'Siklus Hidup': LIFECYCLE_LABELS[r.lifecycleStatus],
    'Lokasi Fisik': r.physicalLocation || '-',
    Tag: (r.tags || []).join(', '),
    Catatan: r.notes || '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Persuratan');
  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    XLSX.writeFile(workbook, `${filenamePrefix}_${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(workbook, `${filenamePrefix}_${dateTag}.xlsx`);
  }
}

export function downloadImportTemplateExcel() {
  const sampleRows = [
    {
      Kategori: 'Surat Masuk',
      'Nomor Agenda': 'AGD-M/2026/001',
      'Nomor Surat': '012/KEMENAG-KAB/II/2026',
      'Tanggal Surat (YYYY-MM-DD)': '2026-02-10',
      'Tanggal Terima/Kirim (YYYY-MM-DD)': '2026-02-12',
      Perihal: 'Undangan Rapat Koordinasi Kurikulum Madrasah',
      'Nama Pengirim': 'Kepala Seksi Pendidikan Madrasah',
      'Instansi Pengirim': 'Kementerian Agama Kabupaten',
      'Nama Penerima': 'Pengasuh Pondok Pesantren Darul Lughah Wal Karomah',
      'Instansi Tujuan': 'Sekretariat Pusat PP.DLWK',
      'Jenis Surat': 'Surat Undangan',
      'Kode Klasifikasi': 'PP.01',
      'Unit Kerja': 'Sekretariat',
      Kepentingan: 'penting',
      Kerahasiaan: 'biasa',
      'Lokasi Fisik': 'Rak A-01 / Map 03',
      Tag: 'kurikulum, koordinasi',
      Catatan: 'Contoh baris impor arsip lama',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Impor_SIMARSIP');
  XLSX.writeFile(wb, 'Template_Impor_Arsip_SIMARSIP.xlsx');
}

export async function parseImportSpreadsheet(file: File): Promise<Record<string, string>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
    defval: '',
  });
  return raw.map((row) => {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      normalized[k.trim()] = String(v ?? '').trim();
    }
    return normalized;
  });
}

export function exportReportPdf(options: {
  title: string;
  periodLabel: string;
  records: ArchiveRecord[];
  settings: SystemSettings | null;
}) {
  const { title, periodLabel, records, settings } = options;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const instName = settings?.kopHeaderLine1 || PPDWK_OFFICIAL_IDENTITY.kopIndonesian;
  const subHeader = settings?.kopHeaderLine2 || PPDWK_OFFICIAL_IDENTITY.kopRegion;
  const addressLine = settings?.kopHeaderLine3 || PPDWK_OFFICIAL_IDENTITY.kopAddressLine;

  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(instName.toUpperCase(), 148.5, 13.5, { align: 'center' });

  doc.setFontSize(10);
  doc.text(subHeader, 148.5, 19, { align: 'center' });

  doc.setTextColor(40, 40, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(addressLine, 148.5, 24, { align: 'center' });

  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(0.7);
  doc.line(14, 26.5, 283, 26.5);
  doc.setLineWidth(0.25);
  doc.line(14, 27.6, 283, 27.6);
  doc.setDrawColor(0, 0, 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(title.toUpperCase(), 148.5, 35, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Periode: ${periodLabel}   |   Tanggal Cetak: ${formatTanggalIndonesia(new Date())}`, 148.5, 40.5, {
    align: 'center',
  });

  const body = records.map((r, i) => [
    String(i + 1),
    r.agendaNumber,
    r.letterNumber,
    formatTanggalPendek(r.letterDate),
    r.direction === 'incoming' ? 'Masuk' : 'Keluar',
    r.subject,
    r.direction === 'incoming'
      ? r.senderInstitution || r.senderName || '-'
      : r.recipientInstitution || r.recipientName || '-',
    r.letterTypeName,
    r.unitName,
    ARCHIVE_STATUS_LABELS[r.archiveStatus],
  ]);

  autoTable(doc, {
    startY: 45,
    head: [
      [
        'No',
        'No. Agenda',
        'No. Surat',
        'Tanggal',
        'Arah',
        'Perihal',
        'Pengirim / Tujuan',
        'Jenis',
        'Unit Kerja',
        'Status',
      ],
    ],
    body,
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [6, 95, 70], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 26 },
      2: { cellWidth: 36 },
      3: { cellWidth: 20 },
      4: { cellWidth: 15 },
      5: { cellWidth: 55 },
      6: { cellWidth: 38 },
      7: { cellWidth: 26 },
      8: { cellWidth: 26 },
      9: { cellWidth: 22 },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120;
  const sigY = Math.min(finalY + 12, 173);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${PPDWK_OFFICIAL_IDENTITY.regulationCity}, ${formatTanggalIndonesia(new Date())}`, 215, sigY);
  doc.text(`${settings?.defaultSignatoryTitle || PPDWK_OFFICIAL_IDENTITY.kepalaPesantrenTitle},`, 215, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(settings?.defaultSignatoryName || PPDWK_OFFICIAL_IDENTITY.kepalaPesantren, 215, sigY + 23);

  doc.save(`${title.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportDispositionPdf(disp: Disposition, archive: ArchiveRecord | undefined, settings: SystemSettings | null) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const instName = settings?.kopHeaderLine1 || PPDWK_OFFICIAL_IDENTITY.kopIndonesian;
  const subHeader = settings?.kopHeaderLine2 || PPDWK_OFFICIAL_IDENTITY.kopRegion;
  const addressLine = settings?.kopHeaderLine3 || PPDWK_OFFICIAL_IDENTITY.kopAddressLine;

  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(instName.toUpperCase(), 105, 15, { align: 'center' });
  doc.setFontSize(10);
  doc.text(subHeader, 105, 20.5, { align: 'center' });
  doc.setTextColor(40, 40, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(addressLine, 105, 25.5, { align: 'center' });

  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(0.7);
  doc.line(15, 28.5, 195, 28.5);
  doc.setLineWidth(0.2);
  doc.line(15, 29.6, 195, 29.6);
  doc.setDrawColor(0, 0, 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('LEMBAR DISPOSISI SURAT MASUK', 105, 36.5, { align: 'center' });

  autoTable(doc, {
    startY: 41,
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 3 },
    body: [
      ['Nomor Surat', disp.letterNumber, 'Nomor Agenda', archive?.agendaNumber || '-'],
      ['Tanggal Surat', formatTanggalIndonesia(archive?.letterDate), 'Tanggal Disposisi', formatTanggalIndonesia(disp.dispositionDate)],
      ['Pengirim', archive?.senderInstitution || archive?.senderName || '-', 'Batas Waktu', disp.dueDate ? formatTanggalIndonesia(disp.dueDate) : '-'],
      ['Perihal', { content: disp.letterSubject, colSpan: 3 }],
      ['Pemberi Disposisi', disp.fromName, 'Diteruskan Kepada', `${disp.toName} (${disp.toUnitName})`],
      ['Status Penyelesaian', { content: DISPOSITION_STATUS_LABELS[disp.status], colSpan: 3 }],
      ['Isi Instruksi / Disposisi', { content: disp.instruction, colSpan: 3 }],
      ['Catatan Tindak Lanjut', { content: disp.followUpNotes || '-', colSpan: 3 }],
    ],
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${PPDWK_OFFICIAL_IDENTITY.regulationCity}, ${formatTanggalIndonesia(disp.dispositionDate)}`, 135, finalY + 12);
  doc.text('Pemberi Disposisi,', 30, finalY + 18);
  doc.text('Penerima Disposisi,', 135, finalY + 18);
  doc.setFont('helvetica', 'bold');
  doc.text(disp.fromName, 30, finalY + 38);
  doc.text(disp.toName, 135, finalY + 38);

  doc.save(`Lembar_Disposisi_${disp.letterNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

/**
 * Cetak Bukti Penerimaan Surat sesuai Pasal 8 Peraturan Kepala Pesantren No. 02 Tahun 2025
 */
export function exportReceiptPdf(archive: ArchiveRecord, settings: SystemSettings | null) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const instName = settings?.kopHeaderLine1 || PPDWK_OFFICIAL_IDENTITY.kopIndonesian;
  const subHeader = settings?.kopHeaderLine2 || PPDWK_OFFICIAL_IDENTITY.kopRegion;
  const addressLine = settings?.kopHeaderLine3 || PPDWK_OFFICIAL_IDENTITY.kopAddressLine;
  const isInvitation = archive.letterTypeName.toLowerCase().includes('undangan');

  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(instName.toUpperCase(), 74, 12, { align: 'center' });
  doc.setFontSize(8.5);
  doc.text(subHeader, 74, 16.5, { align: 'center' });
  doc.setTextColor(40, 40, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(addressLine, 74, 20.5, { align: 'center' });

  doc.setDrawColor(6, 95, 70);
  doc.setLineWidth(0.5);
  doc.line(10, 22.5, 138, 22.5);
  doc.setDrawColor(0, 0, 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('BUKTI PENERIMAAN SURAT', 74, 29, { align: 'center' });

  autoTable(doc, {
    startY: 33,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: [
      ['Nomor Surat', archive.letterNumber],
      ['Nomor Agenda', archive.agendaNumber],
      ['Tanggal Surat', formatTanggalIndonesia(archive.letterDate)],
      ['Jenis Surat', archive.letterTypeName],
      ['Perihal', archive.subject],
      [
        archive.direction === 'incoming' ? 'Pengirim' : 'Tujuan / Objek Surat',
        archive.direction === 'incoming'
          ? [archive.senderName, archive.senderInstitution].filter(Boolean).join(' — ') || '-'
          : [archive.recipientName, archive.recipientInstitution].filter(Boolean).join(' — ') || '-',
      ],
      ...(isInvitation
        ? [['Kesanggupan Kehadiran', '[  ] Hadir (√)     [  ] Tidak Hadir (x)     [  ] Ragu (-)']]
        : []),
    ],
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 95;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`${PPDWK_OFFICIAL_IDENTITY.regulationCity}, ${formatTanggalIndonesia(new Date())}`, 84, finalY + 10);
  doc.text('Pengirim / Kurir,', 16, finalY + 16);
  doc.text('Penerima & Paraf,', 84, finalY + 16);
  doc.text('( ___________________ )', 16, finalY + 34);
  doc.text('( ___________________ )', 84, finalY + 34);

  doc.save(`Bukti_Penerimaan_${archive.letterNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
