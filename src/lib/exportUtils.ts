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

  const instName =
    settings?.kopHeaderLine1 ||
    settings?.institutionName ||
    'PONDOK PESANTREN DARUL LUGHAH WAL KAROMAH';
  const subHeader =
    settings?.kopHeaderLine2 ||
    'SISTEM INFORMASI MANAJEMEN PERSURATAN DAN ARSIP DIGITAL (SIMARSIP)';
  const addressLine =
    settings?.kopHeaderLine3 ||
    [settings?.institutionAddress, settings?.institutionPhone, settings?.institutionEmail]
      .filter(Boolean)
      .join(' · ') ||
    'Sekretariat Pondok Pesantren Darul Lughah Wal Karomah';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(instName.toUpperCase(), 148.5, 14, { align: 'center' });

  doc.setFontSize(10);
  doc.text(subHeader, 148.5, 19.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(addressLine, 148.5, 24.5, { align: 'center' });

  doc.setLineWidth(0.6);
  doc.line(14, 27, 283, 27);
  doc.setLineWidth(0.2);
  doc.line(14, 28, 283, 28);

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
  const sigY = Math.min(finalY + 12, 175);
  doc.setFontSize(9);
  doc.text(`Dicetak pada ${formatTanggalIndonesia(new Date())}`, 220, sigY);
  doc.text(settings?.defaultSignatoryTitle || 'Kepala Tata Usaha / Sekretaris,', 220, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(settings?.defaultSignatoryName || '( ________________________ )', 220, sigY + 23);

  doc.save(`${title.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportDispositionPdf(disp: Disposition, archive: ArchiveRecord | undefined, settings: SystemSettings | null) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const instName =
    settings?.kopHeaderLine1 ||
    settings?.institutionName ||
    'PONDOK PESANTREN DARUL LUGHAH WAL KAROMAH';
  const subHeader = settings?.kopHeaderLine2 || 'LEMBAR DISPOSISI SURAT MASUK';
  const addressLine = settings?.kopHeaderLine3 || settings?.institutionAddress || '';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(instName.toUpperCase(), 105, 16, { align: 'center' });
  doc.setFontSize(11);
  doc.text(subHeader.toUpperCase(), 105, 22, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  if (addressLine) doc.text(addressLine, 105, 27, { align: 'center' });

  doc.setLineWidth(0.7);
  doc.line(15, 31, 195, 31);
  doc.setLineWidth(0.2);
  doc.line(15, 32, 195, 32);

  autoTable(doc, {
    startY: 38,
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
  doc.setFontSize(9.5);
  doc.text('Pemberi Disposisi,', 30, finalY + 18);
  doc.text('Penerima Disposisi,', 135, finalY + 18);
  doc.setFont('helvetica', 'bold');
  doc.text(disp.fromName, 30, finalY + 38);
  doc.text(disp.toName, 135, finalY + 38);

  doc.save(`Lembar_Disposisi_${disp.letterNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
