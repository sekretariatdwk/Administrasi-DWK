-- =====================================================================
-- SI ARSIP (PP DWK) — Setup Bucket & Kebijakan Supabase Storage
-- Jalankan seluruh skrip ini di menu: Supabase Dashboard -> SQL Editor
-- =====================================================================

-- 1. Buat bucket penyimpanan privat "simarsip-files" (maks. 20 MB per file)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'simarsip-files',
  'simarsip-files',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Hapus kebijakan lama jika sebelumnya pernah dijalankan
drop policy if exists "simarsip_read_bucket" on storage.buckets;
drop policy if exists "simarsip_upload_vault" on storage.objects;
drop policy if exists "simarsip_read_vault" on storage.objects;
drop policy if exists "simarsip_delete_vault" on storage.objects;

-- 2b. Izinkan akses metadata bucket "simarsip-files" (wajib untuk anon/publishable key
--     pada bucket privat agar Supabase tidak mengembalikan 404 Bucket not found)
create policy "simarsip_read_bucket"
on storage.buckets
for select
to anon, authenticated
using (id = 'simarsip-files');

-- 3. Izinkan unggah file baru hanya ke folder vault/ di bucket simarsip-files
--    (Path file memakai ID acak + accessKey 192-bit yang disimpan di Firestore)
create policy "simarsip_upload_vault"
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'simarsip-files'
  and name like 'vault/sb_%'
);

-- 4. Izinkan membaca file yang diketahui exact path-nya di folder vault/
--    CATATAN KEAMANAN: Karena aplikasi menggunakan Firebase Auth (bukan Supabase Auth),
--    mode Vercel statis memerlukan policy ini bagi anon key. Untuk privasi ekstra,
--    jangan berikan hak listing publik atau gunakan server Node.js dengan
--    SUPABASE_SERVICE_ROLE_KEY agar policy anon tidak perlu diaktifkan.
create policy "simarsip_read_vault"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'simarsip-files'
  and name like 'vault/sb_%'
);

-- 5. Izinkan penghapusan file (rollback unggahan gagal / hapus permanen)
create policy "simarsip_delete_vault"
on storage.objects
for delete
to anon, authenticated
using (
  bucket_id = 'simarsip-files'
  and name like 'vault/sb_%'
);
