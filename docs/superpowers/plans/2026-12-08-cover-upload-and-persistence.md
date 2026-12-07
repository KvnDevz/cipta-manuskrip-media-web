# Perbaikan Upload Sampul > 5 MB & Persistensi Sampul MySQL — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mencegah crash halaman admin saat unggah sampul > 5 MB melalui validasi klien berlapis + error boundary, serta memindahkan penyimpanan biner WebP sampul ke tabel MySQL `book_covers` (dengan fallback disk) agar sampul tidak hilang saat redeploy GitHub di hosting.

**Architecture:** Bug 1 diselesaikan secara *defense-in-depth*: modul validasi klien murni (`lib/storage/cover-client.ts`) yang membungkus `FormBuku.tsx` sebelum request dikirim dan menangkap kegagalan transport non-redirect, ditambah `app/admin/(terlindungi)/error.tsx`, sementara validasi server di `lib/storage/cover.ts` tetap otoritas akhir. Bug 2 diselesaikan dengan menambah migration idempoten `db/migrations/004_book_covers.sql` dan modul akses DB `lib/storage/cover-db.ts` (dengan auto-create tabel saat `ER_NO_SUCH_TABLE`), memindahkan `processAndSaveCover`/`deleteCoverFile` ke MySQL sebagai satu sumber kebenaran, serta memperbarui `app/covers/[berkas]/route.ts` untuk membaca MySQL lebih dulu lalu fallback ke disk.

**Tech Stack:** Next.js 16.4.2 (App Router, `next build --webpack`), React 19.3, TypeScript 5.9, `mysql2/promise` tanpa ORM, `sharp`, Vitest 5, MySQL 8.4 / MariaDB 11.8 / `mysql-wasm`.

**Spec:** `docs/superpowers/specs/2026-12-08-cover-upload-and-persistence-design.md`

## Global Constraints

- Tanpa ORM dan tanpa BaaS/storage pihak ketiga; semua query memakai `query` / `execute` dari `lib/db/query.ts`.
- Migration wajib idempoten (`CREATE TABLE IF NOT EXISTS`), memakai `ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci` agar kompatibel dengan MySQL 8.4, MariaDB 11.8, dan `mysql-wasm`.
- Tidak boleh ada silent fallback ke disk lokal saat penyimpanan ke MySQL gagal pada `processAndSaveCover`.
- Nilai `books.cover_path` tetap `covers/<uuid>.webp`, URL publik tetap `/covers/<uuid>.webp`, header respons sampul tetap `Cache-Control: public, max-age=31536000, immutable`.
- Berkas `"use server"` hanya boleh mengekspor `async function`, `type`, `interface`, atau `declare` (dijaga oleh `app/admin/berkas-aksi.test.ts`).
- Batas ukuran sampul tetap mengikuti `COVER_MAX_BYTES` dengan bawaan `5242880` byte (5 MiB).
- Bahasa antarmuka dan pesan galat: Bahasa Indonesia.
- Urutan pemeriksaan di repo: `npm.cmd run build` sebelum `npm.cmd run typecheck` (di PowerShell Windows, gunakan `npm.cmd` / `npx.cmd`).
- `npm.cmd test` menghapus isi `books`, `book_covers`, `admin_users`, dan `sessions` di database lokal; setelah selesai seluruh tes, buat ulang akun admin lokal (`test@gmail.com` / `omkegass1234`) agar login lokal tetap berfungsi.

## Review Focus

1. **Batas tepat 5 MiB dan MIME kosong di klien:** Berkas tepat `5_242_880` byte dan berkas dengan `type: ""` harus lolos validasi klien (menyerahkan pemeriksaan decoder ke `sharp` di server), sedangkan `5_242_881` byte, `size: 0`, dan `image/svg+xml` / `application/pdf` harus ditolak di klien. (Dipin di Task 4)
2. **Error navigasi Next.js di wrapper klien:** Ketika Server Action melempar objek redirect Next.js (`digest: "NEXT_REDIRECT;replace;/admin/buku;307;"`) atau `NEXT_HTTP_ERROR_FALLBACK`, wrapper klien wajib melempar ulang error tersebut dan tidak mengubahnya menjadi galat formulir. (Dipin di Task 4)
3. **Resiliensi saat tabel `book_covers` belum dibuat di hosting (`ER_NO_SUCH_TABLE` / errno 1146):** `saveCoverBlob` harus otomatis membuat tabel `book_covers` sekali dan berhasil menyimpan, sementara `readCoverBlob` mengembalikan `null` dan `deleteCoverBlob` mengembalikan `false` tanpa melempar error. (Dipin di Task 1)
4. **Simulasi redeploy GitHub (penghapusan folder `storage/`):** Setelah sampul disimpan lewat `processAndSaveCover` / `simpanBukuBaru`, menghapus seluruh direktori `storage/` di disk harus tetap membuat `GET /covers/<uuid>.webp` mengembalikan status `200` dengan byte WebP yang identik. (Dipin di Task 3)
5. **Integritas byte biner di `scripts/mysql-bridge.mjs` (`mysql-wasm`):** `kolomKeWire()` wajib mempertahankan `charset = 63` untuk kolom BLOB/MEDIUMBLOB (`type: 252, charset: 63`) agar byte WebP non-UTF-8 (`0x80..0xFF`) tidak rusak menjadi karakter replacement, sambil tetap mempertahankan `utf8mb4` (`224`) untuk kolom `TEXT`/`VARCHAR`. (Dipin di Task 1)

---

### File Structure Map

| File | Aksi | Tanggung Jawab |
|---|---|---|
| `db/migrations/004_book_covers.sql` | Create | Migration idempoten pembuat tabel `book_covers` (`MEDIUMBLOB`) |
| `lib/storage/cover-db.ts` | Create | Operasi CRUD biner sampul di MySQL + auto-create tabel saat `ER_NO_SUCH_TABLE` |
| `lib/storage/cover-db.test.ts` | Create | Tes unit & integrasi DB untuk `cover-db.ts` dan logika charset `mysql-bridge.mjs` |
| `scripts/mysql-bridge-charset.mjs` | Create | Fungsi murni penentu charset wire kolom untuk `mysql-bridge.mjs` (dapat diuji tanpa membuka port) |
| `scripts/mysql-bridge.mjs` | Modify | Pakai `charsetKolomWire` di `kolomKeWire()` agar `charset = 63` pada BLOB tidak ditimpa |
| `lib/storage/cover.ts` | Modify | Simpan sampul WebP ke MySQL (`saveCoverBlob`), hapus dari MySQL + best-effort fallback disk |
| `lib/storage/cover.test.ts` | Modify | Verifikasi sampul tersimpan/terhapus di `book_covers` dan fallback hapus disk lama |
| `app/covers/[berkas]/route.ts` | Modify | Baca biner sampul dari MySQL lebih dulu, lalu fallback ke disk |
| `app/covers/[berkas]/route.test.ts` | Modify | Uji sajian dari MySQL (termasuk pasca-hapus `storage/`), fallback disk, dan path traversal |
| `app/admin/(terlindungi)/buku/tambah.test.ts` | Modify | Sesuaikan helper `bersihkan`/`berkasAda`/`berkasTersimpan` ke `book_covers` |
| `app/admin/(terlindungi)/buku/edit-delete.test.ts` | Modify | Sesuaikan helper `bersihkan`/`berkasAda`/`berkasTersimpan` ke `book_covers` |
| `tests/acceptance-fase-2.test.tsx` | Modify | Sesuaikan helper `bersihkan`/`berkasAda`/`berkasTersimpan` ke `book_covers` |
| `tests/acceptance-fase-3.test.tsx` | Modify | Sesuaikan helper `bersihkan`/`berkasAda`/`berkasTersimpan` ke `book_covers` |
| `lib/storage/cover-client.ts` | Create | Validasi berkas klien murni + wrapper klien `useActionState` anti-crash & pelindung redirect |
| `lib/storage/cover-client.test.ts` | Create | Tes unit validasi batas 5 MiB, MIME, pelestarian 15 field teks, redirect, dan error 413/jaringan |
| `app/admin/(terlindungi)/buku/FormBuku.tsx` | Modify | Validasi `onChange` & `onSubmit`, tombol batal pilih berkas di mode edit, wrapper `useActionState`, batas MB dinamis |
| `app/admin/(terlindungi)/buku/tambah/page.tsx` | Modify | Teruskan `maxCoverBytes={coverMaxBytes()}` ke `FormBuku` |
| `app/admin/(terlindungi)/buku/[id]/edit/page.tsx` | Modify | Teruskan `maxCoverBytes={coverMaxBytes()}` ke `FormBuku` |
| `app/admin/(terlindungi)/error.tsx` | Create | Error Boundary berbahasa Indonesia untuk seluruh area admin terlindungi |
| `app/admin/(terlindungi)/buku/FormBuku.test.tsx` | Create | Tes render SSR `FormBuku` (batas MB dinamis, pesan galat) dan `error.tsx` |
| `README.md`, `db/README.md`, `.env.example` | Modify | Dokumentasikan tabel `book_covers`, migration `004`, dan peran `COVER_DIR` sebagai fallback disk |

---

### Task 1: Migration `004_book_covers.sql`, Modul `lib/storage/cover-db.ts`, dan Perbaikan Charset Biner `scripts/mysql-bridge.mjs`

**Files:**
- Create: `db/migrations/004_book_covers.sql`
- Create: `lib/storage/cover-db.ts`
- Create: `scripts/mysql-bridge-charset.mjs`
- Modify: `scripts/mysql-bridge.mjs:215-225`
- Test: `lib/storage/cover-db.test.ts`

**Interfaces:**
- Consumes: `query`, `execute`, `closePool` dari `@/lib/db/query`
- Produces:
  - `DDL_BOOK_COVERS: string` dari `lib/storage/cover-db.ts`
  - `CoverBlob = { mimeType: string; data: Buffer }` dari `lib/storage/cover-db.ts`
  - `saveCoverBlob(filename: string, mimeType: string, data: Buffer): Promise<void>` dari `lib/storage/cover-db.ts`
  - `readCoverBlob(filename: string): Promise<CoverBlob | null>` dari `lib/storage/cover-db.ts`
  - `deleteCoverBlob(filename: string): Promise<boolean>` dari `lib/storage/cover-db.ts`

- [ ] **Step 1: Tulis migration `db/migrations/004_book_covers.sql`**

Buat `db/migrations/004_book_covers.sql` dengan DDL idempoten berikut (kompatibel MySQL 8.4, MariaDB 11.8, dan `mysql-wasm`):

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

- [ ] **Step 2: Jalankan migration untuk memastikan SQL sah dan idempoten**

Run: `npm.cmd run db:migrate; npm.cmd run db:migrate`
Expected: Kedua eksekusi keluar dengan kode `0` dan mencetak `Menjalankan 004_book_covers.sql ... selesai` serta `4 migration diterapkan ke database "cipta_manuskrip_media".`

- [ ] **Step 3: Tulis tes gagal di `lib/storage/cover-db.test.ts`**

Tulis tes yang memverifikasi:
1. `saveCoverBlob` + `readCoverBlob` melakukan round-trip byte biner mentah tanpa korup (termasuk seluruh octet `0x00`, `0x80`, `0xFF`, header WebP `RIFF...WEBP`).
2. `readCoverBlob` mengembalikan `null` bila nama tidak ada.
3. `deleteCoverBlob` menghapus baris dan mengembalikan `true`, lalu pemanggilan kedua mengembalikan `false`.
4. **Review Focus #3:** Jika tabel `book_covers` dihapus sementara (`DROP TABLE IF EXISTS book_covers`), `readCoverBlob` mengembalikan `null` tanpa melempar, `deleteCoverBlob` mengembalikan `false` tanpa melempar, lalu `saveCoverBlob` otomatis membuat tabel `book_covers` kembali dan berhasil menyimpan + terbaca lagi oleh `readCoverBlob`.
5. **Review Focus #5:** Impor `charsetKolomWire` dari `scripts/mysql-bridge-charset.mjs` untuk memastikan `type: 252, charset: 63` menghasilkan `63` (binary), sedangkan `type: 252, charset: 45` dan `type: 253, charset: 0` menghasilkan `224` (`utf8mb4`), dan `type: 253, charset: 255` mempertahankan `255`. (Tidak mengimpor `scripts/mysql-bridge.mjs` secara langsung karena berkas itu mengeksekusi `net.createServer().listen()` di top-level.)

- [ ] **Step 4: Jalankan tes untuk memastikan gagal (Red)**

Run: `npx.cmd vitest run lib/storage/cover-db.test.ts`
Expected: FAIL karena `lib/storage/cover-db.ts` belum ada.

- [ ] **Step 5: Implementasikan `lib/storage/cover-db.ts` dan perbaiki `scripts/mysql-bridge.mjs`**

Di `lib/storage/cover-db.ts`:
- Ekspor `DDL_BOOK_COVERS`, `CoverBlob`, `saveCoverBlob`, `readCoverBlob`, `deleteCoverBlob`.
- Helper internal `apakahTabelBelumAda(error: unknown): boolean` mengecek `code === "ER_NO_SUCH_TABLE"` atau `errno === 1146`.
- `saveCoverBlob`: `INSERT INTO book_covers (filename, mime_type, data, byte_size) VALUES (?, ?, ?, ?)`; bila gagal karena `apakahTabelBelumAda`, jalankan `await execute(DDL_BOOK_COVERS)` lalu ulangi `INSERT` satu kali.
- `readCoverBlob`: `SELECT mime_type, data FROM book_covers WHERE filename = ?`; konversi `row.data` menjadi `Buffer` bila berupa `Uint8Array`; bila `apakahTabelBelumAda`, kembalikan `null`.
- `deleteCoverBlob`: `DELETE FROM book_covers WHERE filename = ?`; kembalikan `hasil.affectedRows > 0`; bila `apakahTabelBelumAda`, kembalikan `false`.

Di `scripts/mysql-bridge-charset.mjs`:
- Ekspor `charsetKolomWire(tipe, charset)`: jika `charset === 63`, langsung kembalikan `63`; selain itu, jika `TIPES_STRING.has(tipe)`, kembalikan `charset > 100 ? charset : 224`; selain itu kembalikan `63`.

Di `scripts/mysql-bridge.mjs:215-225`:
- Impor `charsetKolomWire` dari `./mysql-bridge-charset.mjs` dan pakai di `kolomKeWire(f, skema)` menggantikan ekspresi `TIPES_STRING` lama.

- [ ] **Step 6: Jalankan tes untuk memastikan lulus (Green)**

Run: `npx.cmd vitest run lib/storage/cover-db.test.ts`
Expected: PASS seluruh kasus uji, exit code `0`.

- [ ] **Step 7: Commit**

```powershell
git add db/migrations/004_book_covers.sql lib/storage/cover-db.ts lib/storage/cover-db.test.ts scripts/mysql-bridge-charset.mjs scripts/mysql-bridge.mjs
git commit -m "feat(storage): tambah tabel MySQL book_covers dan modul cover-db"
```

---

### Task 2: Pindahkan `lib/storage/cover.ts` ke Penyimpanan MySQL `book_covers`

**Files:**
- Modify: `lib/storage/cover.ts:1-184`
- Modify: `lib/storage/cover.test.ts:1-266`

**Interfaces:**
- Consumes: `saveCoverBlob`, `deleteCoverBlob` dari `./cover-db`; `coverMaxBytes`, `dirSampul`, `COVER_DIR`, `namaSampulSah` dari `./path`
- Produces (tetap kompatibel penuh dengan pemanggil yang ada):
  - `BATAS_PIKSEL: number`
  - `HasilSimpanSampul = { ok: true; coverPath: string } | { ok: false; error: string }`
  - `processAndSaveCover(fileBuffer: Buffer, mimeType: string): Promise<HasilSimpanSampul>`
  - `deleteCoverFile(coverPath: string): Promise<boolean>`

- [ ] **Step 1: Perbarui `lib/storage/cover.test.ts` terlebih dahulu (TDD)**

Perbarui `lib/storage/cover.test.ts`:
- `beforeEach` membersihkan tabel `book_covers` (`DELETE FROM book_covers`) dan `DIR_UJI`. `afterAll` membersihkan keduanya + memanggil `await closePool()`.
- Helper `bacaSampul(coverPath)` membaca buffer dari `readCoverBlob(path.basename(coverPath))` (tidak lagi membaca disk!).
- Ubah tes `"membuat folder tujuan bila belum ada"` menjadi verifikasi bahwa `processAndSaveCover` menyimpan biner WebP ke `book_covers` **tanpa perlu membuat berkas di disk lokal** (`existsSync(path.join(DIR_UJI, ...))` bernilai `false`, sementara `readCoverBlob(...)` mengembalikan buffer WebP valid).
- Pertahankan seluruh tes validasi yang ada (JPEG/PNG/WebP, tolak non-gambar, tolak SVG, tolak MIME terlarang, tolak > 5 MiB, tolak decompression bomb > 50 juta piksel, resize maks 1600px, withoutEnlargement, pertahankan rasio, UUID unik, nama logis `covers/<uuid>.webp` konsisten meski `COVER_DIR` berubah).
- Pada `describe("deleteCoverFile")`:
  - Uji hapus sampul yang tersimpan di MySQL `book_covers` → mengembalikan `true` dan `readCoverBlob` menjadi `null`.
  - Uji fallback hapus berkas lama yang hanya ada di disk lokal (`DIR_UJI/<uuid>.webp`) → mengembalikan `true` dan berkas disk terhapus.
  - Uji berkas tidak ada, path traversal (`../penting.txt`, `../../package.json`), dan path kosong → mengembalikan `false` dan tidak menyentuh `public/penting.txt`.

- [ ] **Step 2: Jalankan `lib/storage/cover.test.ts` untuk memastikan gagal (Red)**

Run: `npx.cmd vitest run lib/storage/cover.test.ts`
Expected: FAIL karena `processAndSaveCover` masih menulis ke disk, belum ke `book_covers`.

- [ ] **Step 3: Implementasikan perubahan pada `lib/storage/cover.ts`**

Di `lib/storage/cover.ts`:
- Hapus impor `mkdir`, `writeFile` yang tidak terpakai; impor `saveCoverBlob`, `deleteCoverBlob` dari `./cover-db` dan `namaSampulSah` dari `./path`.
- Di `processAndSaveCover`: ganti blok `mkdir` + `writeFile` menjadi `await saveCoverBlob(namaBerkas, "image/webp", keluaran)`. Jika melempar error, kembalikan `menolak("Sampul gagal disimpan. Coba lagi beberapa saat lagi.")` — tanpa fallback menulis ke disk.
- Di `deleteCoverFile(coverPath)`:
  - Tolak path kosong. Ekstrak `nama = path.basename(dicari)`.
  - Tolak lebih awal bila `coverPath` mengandung komponen traversal (pertahankan pemeriksaan `path.relative(dir, tujuan)` terhadap `dirSampul()`).
  - Hapus di DB hanya jika `namaSampulSah(nama)` benar (`terhapusDb = await deleteCoverBlob(nama)` di dalam `try/catch`).
  - Lakukan best-effort penghapusan berkas lama di disk (`access` + `rm` pada `tujuan` di `dirSampul()` hanya bila `namaSampulSah(nama)` atau file memang ada di dalam `dir`, tanpa melempar).
  - Kembalikan `terhapusDb || terhapusDisk`.

- [ ] **Step 4: Jalankan `lib/storage/cover.test.ts` untuk memastikan lulus (Green)**

Run: `npx.cmd vitest run lib/storage/cover.test.ts`
Expected: PASS seluruh kasus uji, exit code `0`.

- [ ] **Step 5: Commit**

```powershell
git add lib/storage/cover.ts lib/storage/cover.test.ts
git commit -m "feat(storage): simpan dan hapus sampul WebP di MySQL book_covers"
```

---

### Task 3: Perbarui Route `/covers/[berkas]` (Baca MySQL + Fallback Disk) dan Selaraskan Tes Integrasi Buku

**Files:**
- Modify: `app/covers/[berkas]/route.ts:1-64`
- Modify: `app/covers/[berkas]/route.test.ts:1-142`
- Modify: `app/admin/(terlindungi)/buku/tambah.test.ts:55-95`
- Modify: `app/admin/(terlindungi)/buku/edit-delete.test.ts:64-90`
- Modify: `tests/acceptance-fase-2.test.tsx:83-125`
- Modify: `tests/acceptance-fase-3.test.tsx:108-174`

**Interfaces:**
- Consumes: `readCoverBlob`, `saveCoverBlob` dari `@/lib/storage/cover-db`; `dirSampul`, `namaSampulSah` dari `@/lib/storage/path`
- Produces: `GET(request: Request, ctx: { params: Promise<{ berkas: string }> }): Promise<Response>` pada `app/covers/[berkas]/route.ts`

- [ ] **Step 1: Tambahkan tes gagal di `app/covers/[berkas]/route.test.ts`**

Perbarui `app/covers/[berkas]/route.test.ts`:
- `beforeEach` dan `afterAll` ikut membersihkan `DELETE FROM book_covers` (dan `closePool()` di `afterAll`).
- Tambahkan tes utama:
  1. Menyajikan sampul yang tersimpan di MySQL `book_covers` dengan status `200`, `content-type: image/webp`, `content-length`, `cache-control` memuat `immutable`, dan isi biner identik.
  2. **Review Focus #4 (simulasi redeploy GitHub):** Simpan sampul via `processAndSaveCover`, hapus seluruh folder `storage/` uji di disk, lalu panggil `GET /covers/<uuid>.webp` → tetap mengembalikan `200` dengan biner WebP valid; setelah `deleteCoverFile`, `GET` mengembalikan `404`.
  3. Pertahankan seluruh tes fallback disk (termasuk di luar folder aplikasi, path traversal ditolak `404`, nama non-UUID ditolak `404`, folder belum ada mengembalikan `404`).

- [ ] **Step 2: Jalankan `app/covers/[berkas]/route.test.ts` untuk memastikan tes baru gagal (Red)**

Run: `npx.cmd vitest run app/covers/[berkas]/route.test.ts`
Expected: FAIL pada tes pembacaan dari MySQL `book_covers`.

- [ ] **Step 3: Implementasikan pembacaan MySQL + fallback disk di `app/covers/[berkas]/route.ts`**

Di `app/covers/[berkas]/route.ts`:
- Tetap cek `if (!namaSampulSah(berkas)) return new Response(null, { status: 404 });`.
- Coba `const dariDb = await readCoverBlob(berkas)` di dalam `try/catch` (bila DB gagal, abaikan dan lanjut fallback disk).
- Jika `dariDb !== null`, kembalikan `200` dengan `new Uint8Array(dariDb.data)`, `content-type: dariDb.mimeType`, `content-length: String(dariDb.data.length)`, `cache-control: "public, max-age=31536000, immutable"`.
- Jika `dariDb === null`, fallback ke `readFile(path.join(dirSampul(), berkas))` (kembalikan `404` bila gagal).

- [ ] **Step 4: Selaraskan helper pemeriksaan sampul di keempat file tes integrasi buku**

Di `app/admin/(terlindungi)/buku/tambah.test.ts`, `app/admin/(terlindungi)/buku/edit-delete.test.ts`, `tests/acceptance-fase-2.test.tsx`, dan `tests/acceptance-fase-3.test.tsx`:
- Di `bersihkan()`: tambahkan `await execute("DELETE FROM book_covers");`.
- Ubah `berkasTersimpan()` menjadi `async`: membaca `SELECT filename FROM book_covers` dari MySQL.
- Ubah `berkasAda(coverPath)` menjadi `async` (`Promise<boolean>`): memeriksa `(await readCoverBlob(path.basename(coverPath))) !== null` dan tambahkan `await` di setiap pemanggil `berkasAda(...)` pada keempat file tes tersebut.

- [ ] **Step 5: Jalankan seluruh suite tes route sampul dan integrasi buku (Green)**

Run: `npx.cmd vitest run app/covers/[berkas]/route.test.ts app/admin/(terlindungi)/buku/tambah.test.ts app/admin/(terlindungi)/buku/edit-delete.test.ts tests/acceptance-fase-2.test.tsx tests/acceptance-fase-3.test.tsx`
Expected: PASS seluruh file tes, exit code `0`.

- [ ] **Step 6: Commit**

```powershell
git add app/covers/[berkas]/route.ts app/covers/[berkas]/route.test.ts app/admin/(terlindungi)/buku/tambah.test.ts app/admin/(terlindungi)/buku/edit-delete.test.ts tests/acceptance-fase-2.test.tsx tests/acceptance-fase-3.test.tsx
git commit -m "feat(covers): sajikan sampul dari MySQL dengan fallback disk dan perbarui tes integrasi"
```

---

### Task 4: Modul Validasi Klien & Pembungkus Action Anti-Crash (`lib/storage/cover-client.ts`)

**Files:**
- Create: `lib/storage/cover-client.ts`
- Test: `lib/storage/cover-client.test.ts`

**Interfaces:**
- Consumes: `AksiFormBuku`, `NilaiFormBuku`, `StateFormBuku` dari `@/app/admin/(terlindungi)/buku/form-state`
- Produces:
  - `COVER_MAX_BYTES_BAWAAN: number` (`5 * 1024 * 1024`)
  - `MIME_SAMPUL_DIIZINKAN: ReadonlySet<string>` (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`)
  - `validasiBerkasSampulKlien(berkas: { size: number; type: string }, maxBytes?: number): string | null`
  - `apakahErrorNavigasiNext(error: unknown): boolean`
  - `pesanGalatUnggahKlien(error: unknown, maxBytes?: number, adaSampul?: boolean): string`
  - `buatAksiFormBukuKlien(action: AksiFormBuku, maxBytes?: number): AksiFormBuku`

- [ ] **Step 1: Tulis tes gagal di `lib/storage/cover-client.test.ts`**

Tulis kasus uji yang mengunci:
1. **Review Focus #1:** `validasiBerkasSampulKlien`:
   - `size: 5 * 1024 * 1024, type: "image/jpeg"` → `null` (diterima)
   - `size: 5 * 1024 * 1024 + 1, type: "image/jpeg"` → pesan galat memuat ukuran aktual dan `"5 MB"`
   - `size: 8 * 1024 * 1024, type: "image/png"` → pesan galat memuat `"8,0 MB"` dan `"5 MB"`
   - `size: 0, type: "image/jpeg"` → `"Berkas sampul kosong."`
   - `size: 1024, type: ""` → `null` (MIME kosong diserahkan ke decoder server)
   - `size: 1024, type: "image/svg+xml"` dan `"application/pdf"` → `"Format sampul harus JPEG, PNG, atau WebP."`
   - Menghormati `maxBytes` kustom (mis. `2 * 1024 * 1024` → menyebut `"2 MB"`).
2. `buatAksiFormBukuKlien`:
   - Ketika `FormData` memuat berkas > 5 MiB: `action` server **tidak dipanggil sama sekali** (`expect(mockAction).not.toHaveBeenCalled()`), mengembalikan `errors.coverPath` berisi pesan batas, mempertahankan seluruh 15 kolom `nilai` yang diketik, menaikkan `percobaan`, dan menyetel `ulangiSampul: true`.
   - Ketika `FormData` memuat berkas kosong (`size: 0`, kondisi mode edit tanpa ganti sampul): meneruskan langsung ke `action` server.
   - Ketika `FormData` memuat berkas valid ≤ 5 MiB: meneruskan ke `action` server dan mengembalikan hasilnya apa adanya.
   - **Review Focus #2:** Ketika `action` melempar `{ digest: "NEXT_REDIRECT;replace;/admin/buku;307;" }` atau `{ digest: "NEXT_HTTP_ERROR_FALLBACK;404" }`: `buatAksiFormBukuKlien` **melempar ulang** error tersebut (tidak ditelan).
   - Ketika `action` melempar `new Error("Body exceeded 6mb limit.")` atau `new Error("An unexpected response was received from the server.")` atau `new TypeError("Failed to fetch")`: tidak melempar ke atas, melainkan mengembalikan state dengan pesan galat Bahasa Indonesia yang jelas (`errors.coverPath` bila terkait body limit/413, atau `errors.form` untuk galat jaringan umum), mempertahankan seluruh 15 kolom `nilai`, dan menaikkan `percobaan`.

- [ ] **Step 2: Jalankan `lib/storage/cover-client.test.ts` untuk memastikan gagal (Red)**

Run: `npx.cmd vitest run lib/storage/cover-client.test.ts`
Expected: FAIL karena `lib/storage/cover-client.ts` belum ada.

- [ ] **Step 3: Implementasikan `lib/storage/cover-client.ts`**

Implementasikan modul murni (tanpa impor `node:*`, `sharp`, atau `lib/db`):
- Format ukuran MB dengan 1 angka desimal koma Indonesia (mis. `(berkas.size / (1024 * 1024)).toFixed(1).replace(".", ",")`) dan batas bulat `Math.max(1, Math.round(maxBytes / (1024 * 1024)))`.
- `bacaNilaiKlien(data: FormData): NilaiFormBuku` membaca seluruh 15 field teks secara identik dengan `bacaNilai` di `actions.ts` (`title`, `slug`, `author`, `synopsis`, `publisherInfo`, `bookInfo`, `status`, `estimatedRelease`, `isbn`, `pricePrint`, `priceEbook`, `formatBuku`, `jenisBuku`, `bahasa`, `ukuranBuku`).
- Di `buatAksiFormBukuKlien`: jika `berkas instanceof File && berkas.size > 0`, validasi dulu dengan `validasiBerkasSampulKlien`; bila gagal langsung kembalikan state galat tanpa memanggil `action`. Bila lolos, panggil `await action(sebelumnya, data)` dalam `try/catch`; lempar ulang bila `apakahErrorNavigasiNext(error)`; untuk error lain bedakan error terkait batas ukuran (`body`, `limit`, `413`, `too large`, `payload`) → taruh di `errors.coverPath`, selain itu → taruh di `errors.form`.

- [ ] **Step 4: Jalankan `lib/storage/cover-client.test.ts` untuk memastikan lulus (Green)**

Run: `npx.cmd vitest run lib/storage/cover-client.test.ts`
Expected: PASS seluruh kasus uji, exit code `0`.

- [ ] **Step 5: Commit**

```powershell
git add lib/storage/cover-client.ts lib/storage/cover-client.test.ts
git commit -m "feat(admin): tambah validasi berkas sampul klien dan pembungkus action aman"
```

---

### Task 5: Integrasikan Validasi Klien ke `FormBuku.tsx`, Teruskan `maxCoverBytes`, dan Tambah `app/admin/(terlindungi)/error.tsx`

**Files:**
- Modify: `app/admin/(terlindungi)/buku/FormBuku.tsx:1-423`
- Modify: `app/admin/(terlindungi)/buku/tambah/page.tsx:1-18`
- Modify: `app/admin/(terlindungi)/buku/[id]/edit/page.tsx:1-62`
- Create: `app/admin/(terlindungi)/error.tsx`
- Test: `app/admin/(terlindungi)/buku/FormBuku.test.tsx`

**Interfaces:**
- Consumes: `COVER_MAX_BYTES_BAWAAN`, `validasiBerkasSampulKlien`, `buatAksiFormBukuKlien` dari `@/lib/storage/cover-client`; `coverMaxBytes` dari `@/lib/storage/path`
- Produces:
  - `FormBuku({ action, awal, mode?, maxCoverBytes? })` di `app/admin/(terlindungi)/buku/FormBuku.tsx`
  - Default export `AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void })` di `app/admin/(terlindungi)/error.tsx`

- [ ] **Step 1: Tulis tes gagal di `app/admin/(terlindungi)/buku/FormBuku.test.tsx`**

Gunakan `renderToStaticMarkup` (selaras dengan tes komponen lain di repo ini):
1. `FormBuku` menerima prop opsional `maxCoverBytes` dan menampilkan angka batas dinamis pada petunjuk sampul (mis. `maxCoverBytes={3 * 1024 * 1024}` → HTML memuat `"maksimal 3 MB"`, bawaan tanpa prop → memuat `"maksimal 5 MB"`).
2. `FormBuku` tetap menampilkan `errors.coverPath` dan `errors.form` dari `awal` dengan `aria-invalid="true"`.
3. `AdminError` (`app/admin/(terlindungi)/error.tsx`) merender pemberitahuan galat Bahasa Indonesia yang ramah (memuat `"Terjadi gangguan"`, tombol `"Coba lagi"`, dan tautan `/admin/buku`).

- [ ] **Step 2: Jalankan `app/admin/(terlindungi)/buku/FormBuku.test.tsx` untuk memastikan gagal (Red)**

Run: `npx.cmd vitest run app/admin/(terlindungi)/buku/FormBuku.test.tsx`
Expected: FAIL karena `maxCoverBytes` belum didukung dan `app/admin/(terlindungi)/error.tsx` belum ada.

- [ ] **Step 3: Perbarui `FormBuku.tsx`, halaman tambah/edit, dan buat `app/admin/(terlindungi)/error.tsx`**

Di `app/admin/(terlindungi)/buku/FormBuku.tsx`:
- Tambahkan prop opsional `maxCoverBytes?: number` (default `COVER_MAX_BYTES_BAWAAN`).
- Gunakan `useMemo(() => buatAksiFormBukuKlien(action, maxCoverBytes), [action, maxCoverBytes])` lalu teruskan ke `useActionState(aksiAman, awal)`.
- Tambahkan `inputSampulRef = useRef<HTMLInputElement>(null)` dan state `galatSampulKlien: string | null`.
- Pada `<input id="cover" ref={inputSampulRef} onChange={...}>`: cek `e.currentTarget.files?.[0]` via `validasiBerkasSampulKlien(berkas, maxCoverBytes)`; set `galatSampulKlien`.
- Pada `<form onSubmit={...}>`: jika `galatSampulKlien !== null`, atau file aktif di `inputSampulRef.current?.files?.[0]` gagal `validasiBerkasSampulKlien`, panggil `e.preventDefault()`, set pesan galat, dan fokuskan `inputSampulRef.current?.focus()`.
- Tampilkan pesan galat `const pesanSampul = galatSampulKlien ?? errors.coverPath;` beserta `aria-invalid={pesanSampul !== undefined}`.
- Di mode `edit`, bila `galatSampulKlien !== null`, tampilkan tombol tipe `"button"` `"Batalkan pilihan berkas"` (pakai gaya ringan selaras admin) yang mereset `inputSampulRef.current.value = ""` dan `setGalatSampulKlien(null)`.
- Hitung `const batasMb = Math.max(1, Math.round(maxCoverBytes / (1024 * 1024)));` dan tampilkan `maksimal ${batasMb} MB` di `<Petunjuk>`.

Di `app/admin/(terlindungi)/buku/tambah/page.tsx` dan `app/admin/(terlindungi)/buku/[id]/edit/page.tsx`:
- Impor `coverMaxBytes` dari `@/lib/storage/path` dan teruskan `maxCoverBytes={coverMaxBytes()}` ke `<FormBuku ... />`.

Di `app/admin/(terlindungi)/error.tsx`:
- Komponen `"use client"` memakai kelas `.admin-page`, `.admin-notice admin-notice-error`, `.admin-primary-button` (`onClick={() => reset()}` bertuliskan `"Coba lagi"`), dan `<Link href="/admin/buku" className="admin-secondary-button">Kembali ke daftar buku</Link>`. Jelaskan kemungkinan penyebab (misalnya ukuran berkas sampul terlalu besar atau koneksi terputus).

- [ ] **Step 4: Jalankan tes komponen dan tes aturan `"use server"` (Green)**

Run: `npx.cmd vitest run app/admin/(terlindungi)/buku/FormBuku.test.tsx app/admin/berkas-aksi.test.ts`
Expected: PASS seluruh kasus uji, exit code `0`.

- [ ] **Step 5: Commit**

```powershell
git add app/admin/(terlindungi)/buku/FormBuku.tsx app/admin/(terlindungi)/buku/tambah/page.tsx app/admin/(terlindungi)/buku/[id]/edit/page.tsx app/admin/(terlindungi)/error.tsx app/admin/(terlindungi)/buku/FormBuku.test.tsx
git commit -m "feat(admin): tambah validasi sampul di klien dan error boundary admin"
```

---

### Task 6: Pembaruan Dokumentasi & Verifikasi Akhir Menyeluruh

**Files:**
- Modify: `README.md`
- Modify: `db/README.md`
- Modify: `.env.example`

**Interfaces:**
- Consumes: Seluruh hasil Task 1–5; pastikan `tests/deploy-config.test.ts` tetap lulus (jangan hapus frasa kunci di `README.md` dan `db/README.md` yang dijaga tes tersebut).

- [ ] **Step 1: Perbarui `README.md`, `db/README.md`, dan `.env.example`**

- Di `README.md`: perbarui keterangan `COVER_DIR` dan bagian Deploy bahwa sampul WebP kini disimpan persisten di tabel MySQL `book_covers` (aman terhadap redeploy GitHub di hosting tanpa perlu volume eksternal), dan `COVER_DIR` hanya dipakai sebagai fallback opsional untuk berkas lama di disk. Jangan hapus bagian `## Deploy`, `Root Directory / Build Context`, atau `ERROR: package.json file not found`.
- Di `db/README.md`: dokumentasikan tabel `book_covers` dari `004_book_covers.sql`.
- Di `.env.example`: perbarui komentar `COVER_DIR=` bahwa sampul baru disimpan di tabel MySQL `book_covers`, sedangkan `COVER_DIR` hanya fallback opsional untuk berkas disk lama.

- [ ] **Step 2: Jalankan `db:migrate`, `build`, `typecheck`, `lint`, dan `test` lengkap**

Run secara berurutan (ingat: `build` sebelum `typecheck`):
1. `npm.cmd run db:migrate` → Expected: exit `0`, 4 migration diterapkan.
2. `npm.cmd run build` → Expected: exit `0`, build webpack bersih.
3. `npm.cmd run typecheck` → Expected: exit `0`, tanpa keluaran galat.
4. `npm.cmd run lint` → Expected: exit `0`, tanpa error ESLint.
5. `npm.cmd test` → Expected: exit `0`, 100% seluruh suite tes lulus (0 gagal).

- [ ] **Step 3: Pulihkan akun admin lokal pasca `npm test` dan verifikasi ulang**

Karena `npm test` mengosongkan tabel `admin_users` di DB lokal:
Run: `$env:ADMIN_PASSWORD = 'omkegass1234'; npm.cmd run db:create-admin -- --email test@gmail.com`
Expected: exit `0`, mencetak `Admin test@gmail.com dibuat.`

- [ ] **Step 4: Commit dokumentasi (dan docs spec/plan bila diinginkan)**

```powershell
git add README.md db/README.md .env.example
git commit -m "docs: dokumentasikan penyimpanan sampul persisten di MySQL book_covers"
```
