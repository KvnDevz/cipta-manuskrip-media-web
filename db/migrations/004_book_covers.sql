-- Migration 004 — Penyimpanan biner sampul buku di MySQL (`book_covers`)
--
-- Menyimpan hasil sampul WebP (maks 1600px, kualitas 82) langsung di MySQL
-- agar sampul tidak hilang setiap kali hosting melakukan redeploy dari GitHub
-- pada filesystem/container ephemeral.
--
-- Tidak memakai foreign key ke `books.id` karena alur kompensasi di
-- `lib/books/manage.ts` menulis sampul sebelum INSERT buku, mengganti sampul
-- lama sesudah UPDATE, dan menghapus sampul sesudah DELETE buku.
--
-- Idempoten: aman dijalankan berkali-kali lewat `npm run db:migrate` maupun
-- diimpor manual di phpMyAdmin (kompatibel MySQL 8.4, MariaDB 11.8, mysql-wasm).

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
