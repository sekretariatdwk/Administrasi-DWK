# Panduan Teknis & Operasional SIMARSIP

**SIMARSIP (Sistem Informasi Manajemen Persuratan dan Arsip Digital)** adalah aplikasi manajemen surat masuk, surat keluar, disposisi, penomoran otomatis, dan kearsipan digital berbasis React, TypeScript, Express, Firebase Authentication, dan Cloud Firestore.

---

## 1. Prasyarat & Instalasi

1. **Runtime**: Node.js v20 atau lebih baru (`npm install`).
2. **Database & Autentikasi**: Konfigurasi Firebase (`firebase-applet-config.json`) sudah terpasang.
   - Autentikasi menggunakan **Google Sign-In** via Firebase Authentication.
   - Database menggunakan **Cloud Firestore** dengan aturan keamanan di `firestore.rules` (Eight-Pillars RBAC).
3. **Variabel Lingkungan (Opsional)**:
   - `GEMINI_API_KEY`: Dikonfigurasi melalui panel **Settings > Secrets** (server-side only). Mengaktifkan fitur ekstraksi/OCR cerdas untuk pratinjau metadata surat saat mengunggah dokumen.
   - `PORT`: Default `3000`.

Menjalankan aplikasi:
```bash
npm run dev     # Mode pengembangan (Express + Vite pada port 3000)
npm run build   # Build produksi frontend
npm start       # Menjalankan server produksi (node server.ts)
```

---

## 2. Pengaturan Administrator Pertama (Bootstrap)

1. Buka aplikasi dan klik **Masuk dengan Akun Google**.
2. Login pertama menggunakan email Super Administrator awal:
   `adarullughahwalkaromah@gmail.com`
3. Saat akun tersebut masuk pertama kali, sistem otomatis:
   - Memberikan peran **`super_admin`** dan status **`active`**.
   - Menginisialisasi data master awal (`system_settings/main`, Lembaga Utama, 5 Unit Kerja default, 16 Jenis Surat standar, 6 Kode Klasifikasi + jadwal retensi, dan format penomoran standar).
4. Pengguna lain yang masuk untuk pertama kali akan berstatus **`pending` (Menunggu Persetujuan)**. Super Administrator harus menyetujui akun, menentukan peran (`admin_persuratan`, `operator`, `pimpinan`, atau `viewer`), dan menetapkan unit kerja pada menu **Administrasi Sistem > Manajemen Pengguna**.

---

## 3. Penyimpanan Dokumen & Integrasi Eksternal

- **Private Document Vault (`/storage/vault/`)**:
  Setiap dokumen yang diunggah melalui form Surat Masuk/Keluar atau Ganti Versi disimpan secara privat pada vault server dengan SHA-256 checksum deduplication dan hanya dapat diunduh atau dipratinjau melalui endpoint terproteksi (`/api/files/:fileId`) yang memverifikasi **Firebase ID Token** (`Bearer`) dan **Access Key** per dokumen dari Firestore.
- **Integrasi Google Drive (Opsional)**:
  Apabila lembaga membutuhkan sinkronisasi langsung ke Google Drive institusi, fitur tersebut memerlukan aktivasi OAuth Google Workspace (`https://www.googleapis.com/auth/drive.file`). Saat ini pencadangan resmi tersedia penuh melalui paket **Backup & Restore (`.zip`)** lintas perangkat.

---

## 4. Prosedur Backup, Restore & Pembersihan Data Demo

1. **Data Demonstrasi**:
   - Pada Dashboard kosong, Administrator dapat menekan **Muat Data Contoh (Demo)** untuk menguji fitur surat, disposisi, dan grafik.
   - Sebelum penggunaan produksi penuh, klik **Bersihkan Data Demo** untuk menghapus catatan berlabel `[DEMO]`.
2. **Backup Lengkap (`.zip`)**:
   - Buka **Administrasi Sistem > Backup dan Restore**.
   - Klik **Unduh Backup Lengkap (.zip)**. Paket berisi `metadata/simarsip-backup.json`, dokumen digital di `files/`, dan `manifest.json` dengan checksum SHA-256.
3. **Restore**:
   - Sebelum memulihkan paket `.zip`, sistem mewajibkan administrator membuat snapshot pratinjau & backup pra-restore terlebih dahulu agar data berjalan tetap aman.

---

## 5. Pintasan Papan Ketik (Keyboard Shortcuts)

- `Ctrl + K` / `Cmd + K`: Buka Pencarian Global Arsip.
- `Ctrl + N` / `Cmd + N`: Catat Surat Baru cepat (untuk Operator ke atas).
- `Esc`: Tutup jendela pencarian.
