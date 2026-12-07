# Desain Perbaikan Upload Sampul > 5 MB & Persistensi Sampul Antar-Redeploy

Tanggal: 2026-12-08  
Status: Disetujui

## 1. Latar Belakang & Tujuan (Intent and Why)

Dua bug produksi dilaporkan pada panel admin buku dan tampilan sampul di hosting:

1. **Bug 1 — Upload sampul > 5 MB lolos dan membuat halaman crash (*"This page couldn't load"*):**
   - Di `app/admin/(terlindungi)/buku/FormBuku.tsx`, `<input id="cover" type="file">` tidak memiliki validasi ukuran maupun tipe MIME di sisi klien. Berkas > 5 MB langsung dikirim utuh melalui Server Action `multipart/form-data`.
   - Di `next.config.mjs`, `experimental.serverActions.bodySizeLimit` disetel `6mb` (`5 MiB + 1 MiB`). Berkas > ~6 MB dipotong lebih dulu oleh parser Next.js (`action-handler.js`) dengan `ApiError(413, "Body exceeded 6mb limit")` yang diubah menjadi HTTP 500 + rejected promise (atau diputus reverse proxy hosting dengan 413 non-RSC) *sebelum* `processAndSaveCover()` berjalan.
   - Karena tidak ada Error Boundary (`error.tsx`) di `app/` maupun `app/admin/`, error tak tertangkap dari `useActionState` menjatuhkan seluruh halaman admin dan menghapus isian form.

2. **Bug 2 — Semua sampul hilang setiap kali update source code di GitHub & redeploy di hosting:**
   - Di `lib/storage/path.ts`, jika `COVER_DIR` kosong (bawaan `.env.example`), sampul ditulis ke `<folder-aplikasi>/storage/covers/<uuid>.webp`. Folder `/storage/` diabaikan `.gitignore`, dan MySQL hanya menyimpan teks `books.cover_path`.
   - Saat hosting (Hostinger Node.js / Nixpacks) membangun ulang rilis/container dari GitHub, seluruh file di `storage/covers/` lama terhapus. Baris buku di MySQL tetap ada, tetapi `GET /covers/[berkas]` (`app/covers/[berkas]/route.ts`) tidak menemukan berkas di disk dan mengembalikan `404`.

**Tujuan akhir:**
- Admin yang memilih sampul > 5 MB (atau format salah) langsung mendapat pesan galat yang jelas di formulir tanpa halaman crash dan tanpa kehilangan isian yang sudah diketik.
- Sampul yang sudah diunggah bertahan 100% setiap kali source code di-push ke GitHub dan di-redeploy di hosting, tanpa perlu konfigurasi persistent volume atau layanan storage pihak ketiga.

---

## 2. Goals, Non-Goals, dan Anti-Goals

### Goals
- Menolak berkas sampul > batas (`COVER_MAX_BYTES`, bawaan 5 MiB) dan format non-JPEG/PNG/WebP **sebelum** request dikirim ke server, dengan seluruh isian teks formulir tetap utuh.
- Mencegah halaman admin crash total apabila terjadi galat transport, 413 dari reverse proxy, atau exception tak terduga saat submit Server Action.
- Menyimpan hasil sampul WebP (sudah diperkecil maksimal 1600px oleh `sharp`) secara persisten di database MySQL/MariaDB yang sama, dan menyajikannya lewat route `/covers/[berkas]` yang sudah ada.
- Mempertahankan kompatibilitas penuh dengan struktur URL `/covers/<uuid>.webp`, nilai `books.cover_path` (`covers/<uuid>.webp`), header cache `immutable`, serta fallback baca/hapus untuk berkas disk lama.

### Non-Goals
- Mengubah batas maksimal ukuran sampul (tetap 5 MiB bawaan / mengikuti `COVER_MAX_BYTES`).
- Melakukan kompresi/resize gambar di sisi browser (pemrosesan gambar tetap di server memakai `sharp` agar kualitas dan keamanan validasi decoder tetap terkendali).
- Menggunakan object storage pihak ketiga (S3/R2/Supabase Storage) atau ORM baru.
- Memulihkan sampul lama yang sudah terlanjur terhapus dari disk hosting sebelumnya (hanya sampul yang diunggah setelah perbaikan ini — atau yang masih ada di disk saat fallback — yang tersaji).

### Anti-Goals
- **Silent fallback ke disk saat simpan gagal:** jika penyimpanan ke MySQL gagal, `processAndSaveCover` tidak boleh diam-diam menulis ke disk lokal, karena itu akan menyembunyikan masalah dan mengulang Bug 2.
- **Menghilangkan isian form saat validasi gagal:** melanggar brief §8; semua kolom teks harus tetap terjaga.
- **Memecah redirect Server Action:** penanganan error di klien tidak boleh menelan `NEXT_REDIRECT` saat simpan/ubah buku berhasil.
- **Merusak kompatibilitas MariaDB 11.8 / MySQL 8.4 / `mysql-wasm`:** migration baru wajib idempoten dan memakai kolasi `utf8mb4_unicode_ci`.

---

## 3. Batasan Teknis (Constraints)

- Stack: Next.js 16.4.2 (App Router, `next build --webpack`), React 19.3, TypeScript 5.9, `mysql2` tanpa ORM, `sharp`, Vitest 5.
- Database target: MySQL 8.4 (lokal), MariaDB 11.8 (hosting Hostinger), dan `mysql-wasm` bridge (`scripts/mysql-bridge.mjs`).
- Hosting: redeploy otomatis dari GitHub di belakang CDN (`hcdn`) tanpa jaminan persistent volume di filesystem container.
- Aturan `"use server"` dijaga oleh `app/admin/berkas-aksi.test.ts`: berkas `"use server"` hanya boleh mengekspor `async function`, `type`, `interface`, atau `declare`.
- Seluruh tes memakai satu database secara berurutan (`fileParallelism: false`) dan memuat `.env.local` via `vitest.setup.ts`.

---

## 4. Pendekatan yang Dipertimbangkan (Approaches)

### Bug 1 — Upload Cover > 5 MB & Crash Halaman
Hanya ada satu jalur yang sehat: **pertahanan berlapis (*defense-in-depth*)**:
1. Validasi klien instan pada pemilihan berkas & sebelum pemanggilan Server Action (mencegah pengiriman payload besar ke Next.js/proxy sejak awal).
2. Penanganan galat transport/action non-redirect di wrapper klien `FormBuku` agar error 413/500/jaringan berubah menjadi pesan galat inline tanpa merusak state form.
3. Error Boundary `app/admin/(terlindungi)/error.tsx` sebagai jaring pengaman terakhir.
4. Validasi server di `lib/storage/cover.ts` tetap aktif sebagai otoritas akhir.

### Bug 2 — Persistensi Sampul Antar-Redeploy
Tiga pendekatan dibandingkan:

| Opsi | Ringkasan | Trade-off |
|---|---|---|
| **Opsi A — Simpan WebP di MySQL (`book_covers` / `MEDIUMBLOB`) + fallback disk** *(Dipilih)* | Biner WebP hasil `sharp` (~50–250 KB/buku) disimpan di tabel `book_covers` di MySQL/MariaDB yang sama; `GET /covers/[berkas]` baca DB lebih dulu lalu fallback ke disk, tetap dengan `Cache-Control: immutable`. | Tahan 100% terhadap redeploy GitHub di hosting mana pun tanpa konfigurasi volume atau layanan baru; ikut backup DB. Ukuran DB bertambah ~100–250 KB per buku dan perlu 1 migration SQL baru (`004_book_covers.sql`). |
| **Opsi B — `COVER_DIR` ke folder persisten di luar aplikasi** | Tidak ubah skema DB; hanya set env var `COVER_DIR` ke path luar direktori deploy. | Gagal pada hosting container ephemeral (mis. Hostinger Managed Node.js Web Apps) yang mereset filesystem container tiap redeploy. |
| **Opsi C — Object Storage (Cloudflare R2 / S3)** | Upload WebP ke bucket eksternal via SDK/API. | Skalabel untuk ribuan aset besar, tetapi menambah akun pihak ketiga, kredensial, dan beban operasional untuk pemilik CV. |

**Keputusan pengguna:** **Opsi A** dipilih agar sampul permanen anti-hilang di setiap redeploy GitHub tanpa ketergantungan konfigurasi volume atau layanan eksternal.

---

## 5. Rancangan Detail

### 5.1 Bug 1 — Validasi Klien, Pembungkus Action Aman, dan Error Boundary Admin

#### A. Helper validasi berkas klien (`lib/storage/cover-client.ts`)
Modul murni tanpa impor `node:*` atau `sharp` (aman di-bundle ke klien dan mudah diuji di Vitest):
- Konstanta bersama:
  - `COVER_MAX_BYTES_BAWAAN = 5 * 1024 * 1024` (5 MiB)
  - `MIME_SAMPUL_DIIZINKAN`: `image/jpeg`, `image/jpg`, `image/png`, `image/webp`
- Fungsi `validasiBerkasSampulKlien(berkas: { size: number; type: string }, maxBytes: number): string | null`:
  - Jika `berkas.size === 0` → `"Berkas sampul kosong."`
  - Jika `berkas.size > maxBytes` → pesan yang menyebut ukuran berkas aktual (dalam MB 1 desimal, format Indonesia) dan batas maksimum (mis. `"Ukuran sampul (7,4 MB) melebihi batas 5 MB. Pilih berkas yang lebih kecil."`).
  - Jika `berkas.type.trim() !== ""` dan tidak ada dalam `MIME_SAMPUL_DIIZINKAN` → `"Format sampul harus JPEG, PNG, atau WebP."`
  - Jika sah → `null`.
- Fungsi `apakahErrorNavigasiNext(error: unknown): boolean`:
  - Memeriksa apakah `error` adalah objek dengan `digest` string berawalan `"NEXT_REDIRECT"` atau `"NEXT_HTTP_ERROR_FALLBACK"` agar error kendali Next.js selalu dilempar ulang.
- Fungsi `pesanGalatUnggahKlien(error: unknown, batasBytes: number, adaSampul: boolean): string`:
  - Menerjemahkan error transport/413/body-limit dari Server Action ke pesan Bahasa Indonesia yang jelas bagi admin (mis. menyebut kemungkinan ukuran sampul melebihi batas jika pesan error mengandung `body`/`limit`/`413` atau ada berkas sampul terlampir, dan pesan gangguan koneksi untuk kegagalan jaringan umum).

#### B. Pembaruan `FormBuku.tsx` dan halaman pemanggilnya
- `app/admin/(terlindungi)/buku/tambah/page.tsx` dan `app/admin/(terlindungi)/buku/[id]/edit/page.tsx` membaca `coverMaxBytes()` dari `@/lib/storage/path` dan meneruskannya ke `<FormBuku maxCoverBytes={...} />`.
- Di `FormBuku.tsx`:
  - Prop opsional `maxCoverBytes = COVER_MAX_BYTES_BAWAAN`.
  - State lokal `galatSampulKlien: string | null` dan `ref` ke `<input id="cover">`.
  - Handler `onChange` pada `<input id="cover">`:
    - Jika tidak ada file dipilih (`files.length === 0`) → `setGalatSampulKlien(null)`.
    - Jika ada file → jalankan `validasiBerkasSampulKlien(file, maxCoverBytes)` dan simpan hasilnya ke `galatSampulKlien`.
    - Di mode `edit`, jika `galatSampulKlien` aktif, tampilkan tombol kecil `"Batalkan pilihan berkas"` untuk mereset `inputRef.current.value = ""` dan membersihkan `galatSampulKlien` sehingga admin tidak bingung atau tidak sengaja mengirim berkas bermasalah.
  - Pesan galat yang ditampilkan di bawah `#cover`: `galatSampulKlien ?? errors.coverPath`.
  - **Pembungkus `useActionState` di sisi klien:**
    - `useActionState` menerima fungsi pembungkus `aksiKlien(sebelumnya, formData)`:
      1. Membaca `nilai` teks dari `formData` (seluruh 15 kolom teks) sehingga saat gagal di klien, tidak satu pun isian yang hilang.
      2. Memeriksa `const berkas = formData.get("cover")`: jika `berkas instanceof File && berkas.size > 0`, jalankan `validasiBerkasSampulKlien(berkas, maxCoverBytes)`. Jika gagal → kembalikan `{ errors: { coverPath: pesan }, nilai, percobaan: sebelumnya.percobaan + 1, ulangiSampul: true }` secara langsung di klien **tanpa mengirim request HTTP ke server**.
      3. Jika lolos → panggil `await action(sebelumnya, formData)` di dalam `try/catch`:
         - Pada `catch (error)`: jika `apakahErrorNavigasiNext(error)` benar → `throw error` (agar `redirect("/admin/buku")` bekerja normal).
         - Selain itu → kembalikan state gagal dengan `errors: { form: pesanGalatUnggahKlien(...) }` (atau `coverPath` bila terdeteksi body limit), `nilai` yang sudah diketik, `percobaan + 1`, dan `ulangiSampul: adaSampul`.
  - Tambahan perlindungan `onSubmit`: jika `galatSampulKlien` sudah aktif saat tombol submit diklik, panggil `e.preventDefault()` dan fokuskan ke `#cover` sehingga berkas > 5 MB bahkan tidak diproses oleh form submission.
  - Petunjuk batas ukuran di UI menampilkan `Math.round(maxCoverBytes / 1024 / 1024)` MB agar selalu sinkron dengan `COVER_MAX_BYTES`.

#### C. Error Boundary Admin (`app/admin/(terlindungi)/error.tsx`)
- Komponen `"use client"` Next.js Error Boundary di dalam route group `(terlindungi)` sehingga seluruh halaman admin terlindungi memiliki layar pemulihan ramah Bahasa Indonesia memakai kelas gaya admin yang sudah ada (`.admin-page`, `.admin-notice-error`, tombol `"Coba lagi"` yang memanggil `reset()`, dan tautan `"Kembali ke daftar buku"` ke `/admin/buku`).

---

### 5.2 Bug 2 — Persistensi Sampul di MySQL (`book_covers`) + Fallback Disk

#### A. Migration baru (`db/migrations/004_book_covers.sql`)
Idempoten, kompatibel MySQL 8.4, MariaDB 11.8, dan `mysql-wasm`:

```sql
CREATE TABLE IF NOT EXISTS book_covers (
  filename VARCHAR(64) NOT NULL,
  mime_type VARCHAR(50) NOT NULL DEFAULT 'image/webp',
  data MEDIUMBLOB NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (filename)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci;
```

**Alasan desain skema:**
- `filename` (`<uuid>.webp`, 41 karakter) menjadi `PRIMARY KEY`: pencarian `GET /covers/[berkas]` langsung memakai indeks primary key tanpa join ke tabel `books`.
- Tidak ada foreign key ke `books.id` karena alur kompensasi di `lib/books/manage.ts` sengaja menyimpan sampul *sebelum* `INSERT INTO books` (dan menghapus sampul lama *sesudah* `UPDATE books` atau `DELETE FROM books`). Model tanpa FK menjaga seluruh alur kompensasi yang sudah teruji tetap utuh tanpa mengubah kontrak `manage.ts`.
- `MEDIUMBLOB` menampung hingga 16 MiB (sampul WebP hasil `sharp` maks 1600px umumnya 50–400 KB).
- Kolasi `utf8mb4_unicode_ci` mengikuti `001_init.sql` agar kompatibel penuh dengan MariaDB.

#### B. Modul akses tabel sampul (`lib/storage/cover-db.ts`)
Menggunakan `query` dan `execute` dari `@/lib/db/query` (memakai pool koneksi yang sama):
- `DDL_BOOK_COVERS`: DDL `CREATE TABLE IF NOT EXISTS book_covers (...)` yang identik dengan `004_book_covers.sql`.
- `saveCoverBlob(filename: string, mimeType: string, data: Buffer): Promise<void>`:
  - Menjalankan `INSERT INTO book_covers (filename, mime_type, data, byte_size) VALUES (?, ?, ?, ?)`.
  - **Call desain (resiliensi deploy Hostinger):** bila query melempar `ER_NO_SUCH_TABLE` (errno `1146`), modul menjalankan `DDL_BOOK_COVERS` sekali lalu mengulang `INSERT` satu kali. Dengan begitu, jika kode baru ter-deploy ke Hostinger sebelum admin sempat menjalankan `npm run db:migrate` atau impor SQL di phpMyAdmin, unggahan pertama tidak gagal.
- `readCoverBlob(filename: string): Promise<{ mimeType: string; data: Buffer } | null>`:
  - Menjalankan `SELECT mime_type, data FROM book_covers WHERE filename = ?`.
  - Jika ditemukan, memastikan `data` dikembalikan sebagai `Buffer` (`Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data)`).
  - Jika tidak ditemukan, atau jika tabel belum ada (`ER_NO_SUCH_TABLE`), mengembalikan `null`.
- `deleteCoverBlob(filename: string): Promise<boolean>`:
  - Menjalankan `DELETE FROM book_covers WHERE filename = ?`.
  - Mengembalikan `hasil.affectedRows > 0`. Jika `ER_NO_SUCH_TABLE`, mengembalikan `false`.

#### C. Perubahan `lib/storage/cover.ts`
- `processAndSaveCover(fileBuffer, mimeType)`:
  - Urutan validasi & pemrosesan `sharp` (ukuran ≤ `coverMaxBytes()`, MIME, `metadata()`, format decoder, `BATAS_PIKSEL`, `.rotate().resize(1600, inside, withoutEnlargement).webp({ quality: 82 })`) **tidak berubah**.
  - Langkah simpan diganti dari `mkdir` + `writeFile` ke `await saveCoverBlob(namaBerkas, "image/webp", keluaran)`.
  - Jika `saveCoverBlob` gagal → kembalikan `{ ok: false, error: "Sampul gagal disimpan. Coba lagi beberapa saat lagi." }` (tidak fallback diam-diam ke disk).
  - Tetap mengembalikan `{ ok: true, coverPath: "${COVER_DIR}/${namaBerkas}" }`.
- `deleteCoverFile(coverPath)`:
  - Memeriksa path kosong dan traversal seperti sebelumnya, lalu mengekstrak `nama = path.basename(dicari)`.
  - Hanya menyentuh DB bila `namaSampulSah(nama)` bernilai benar (menutup input liar), memanggil `deleteCoverBlob(nama)` di dalam `try/catch`.
  - Tetap melakukan best-effort penghapusan berkas di `dirSampul()` (untuk membersihkan sampul lama warisan disk bila ada), dengan validasi path relatif yang sama.
  - Mengembalikan `true` jika berhasil menghapus dari DB atau dari disk; `false` bila tidak ada atau gagal, tanpa pernah melempar.

#### D. Perubahan `app/covers/[berkas]/route.ts`
- Validasi `namaSampulSah(berkas)` tetap gerbang pertama (`404` jika gagal).
- Alur baca:
  1. Coba baca dari MySQL lewat `readCoverBlob(berkas)` di dalam `try/catch`. Jika ada → sajikan `200` dengan `content-type: tersimpan.mimeType`, `content-length`, dan `cache-control: public, max-age=31536000, immutable`.
  2. Jika tidak ada di MySQL (atau DB tidak mengembalikan baris) → fallback baca disk `readFile(path.join(dirSampul(), berkas))`. Jika ada → sajikan `200` dengan `image/webp` dan header cache yang sama.
  3. Jika keduanya tidak menemukan berkas → kembalikan `404`.

#### E. Kompatibilitas `scripts/mysql-bridge.mjs` untuk kolom `MEDIUMBLOB`
- Di `scripts/mysql-bridge.mjs` (`kolomKeWire`), `TIPES_STRING` memuat tipe `252` (`MYSQL_TYPE_BLOB` yang dipakai MySQL/WASM baik untuk `TEXT` maupun `BLOB`/`MEDIUMBLOB`), dan saat ini setiap `f.charset <= 100` pada `TIPES_STRING` ditimpa menjadi `224` (`utf8mb4`). Akibatnya `MEDIUMBLOB` (`type: 252, charset: 63`) akan dikirim sebagai teks UTF-8 dan merusak byte gambar WebP saat dibaca `mysql2`.
- Perbaikan terarah di `kolomKeWire()`: pertahankan `charset = 63` (binary) apabila `f.charset === 63` (atau `BINARY_FLAG` aktif pada kolom BLOB) agar `mysql2` menerima `Buffer` biner utuh di `mysql-wasm` sama seperti di MySQL 8.4 dan MariaDB 11.8.

#### F. Dokumentasi
- Perbarui `README.md`, `db/README.md`, dan `.env.example` agar menjelaskan bahwa sampul kini disimpan persisten di tabel MySQL `book_covers` (tahan redeploy GitHub), `004_book_covers.sql` didokumentasikan, dan `COVER_DIR` kini hanya berfungsi sebagai fallback opsional untuk berkas lama di disk.

---

## 6. Keputusan Desain yang Dibuat oleh AI (Untuk Ditinjau Pengguna)

1. **Auto-create tabel `book_covers` saat `ER_NO_SUCH_TABLE` pada unggahan pertama:** selain tetap menyediakan file migration resmi `db/migrations/004_book_covers.sql`, `saveCoverBlob` akan membuat tabelnya otomatis jika Hostinger keburu redeploy sebelum admin menjalankan migration secara manual.
2. **Tidak lagi menulis salinan ke disk lokal pada unggahan baru:** penyimpanan baru hanya menulis ke MySQL `book_covers` sebagai satu sumber kebenaran, sementara `GET /covers/[berkas]` dan `deleteCoverFile` tetap mendukung fallback disk untuk berkas lama.
3. **Batas ukuran tetap 5 MiB (`5242880` byte) sesuai `.env.example` dan `COVER_MAX_BYTES`:** pesan galat klien menampilkan ukuran berkas yang dipilih dan batas MB yang aktif agar konsisten dengan server.
4. **Input berkas tidak langsung dihapus paksa saat salah pilih di mode edit:** pesan galat tampil inline dan submit diblokir, ditambah tombol `"Batalkan pilihan berkas"` bila admin ingin kembali mempertahankan sampul lama.
5. **Memperbaiki penanganan charset biner di `scripts/mysql-bridge.mjs`:** alih-alih mengubah query SQL produksi menjadi `TO_BASE64`/`HEX`, kita memperbaiki 1 baris di `kolomKeWire()` agar kolom `MEDIUMBLOB` (`charset = 63`) tidak ditimpa ke UTF-8 saat memakai `mysql-wasm`.

---

## 7. Apa yang Diserahkan ke Implementer (Builder)

- Penamaan kelas CSS tambahan ringan bila diperlukan untuk tombol `"Batalkan pilihan berkas"` atau tombol pemulihan di `error.tsx` (selaras dengan token/kelas `admin-*` yang ada di `app/globals.css`).
- Struktur spesifik kasus tes baru dan pembaruan helper `bersihkan()` / `berkasAda()` pada berkas tes yang ada (`cover.test.ts`, `route.test.ts`, `tambah.test.ts`, `edit-delete.test.ts`, `acceptance-fase-2.test.tsx`, `acceptance-fase-3.test.tsx`, serta tes baru untuk validasi klien & `FormBuku`), dengan syarat **semua tes lama dan baru lulus**, plus tes regresi eksplisit bahwa sampul tetap tersaji `200` setelah folder `storage/` dihapus.
- Menjalankan `npm run db:migrate`, `npm test`, `npm run lint`, `npm run build`, dan `npm run typecheck` (dengan urutan build sebelum typecheck sesuai `README.md`) sebagai verifikasi akhir.
