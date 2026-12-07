import { execute, query } from "../db/query";

/**
 * Skema tabel `book_covers` — identik dengan `db/migrations/004_book_covers.sql`.
 *
 * Disimpan juga di sini supaya unggahan pertama di hosting (mis. Hostinger
 * setelah redeploy GitHub) tetap berhasil meski admin belum sempat menjalankan
 * `npm run db:migrate` atau impor SQL secara manual.
 */
export const DDL_BOOK_COVERS = `
CREATE TABLE IF NOT EXISTS book_covers (
  filename VARCHAR(64) NOT NULL,
  mime_type VARCHAR(50) NOT NULL DEFAULT 'image/webp',
  data MEDIUMBLOB NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (filename)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4
  COLLATE = utf8mb4_unicode_ci
`.trim();

export type CoverBlob = {
  mimeType: string;
  data: Buffer;
};

type BarisCover = {
  mime_type: string;
  data: Buffer | Uint8Array;
};

function apakahTabelBelumAda(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const err = error as { code?: unknown; errno?: unknown };
  return err.code === "ER_NO_SUCH_TABLE" || err.errno === 1146;
}

/**
 * Menyimpan biner sampul WebP ke tabel MySQL `book_covers`.
 *
 * Bila tabel belum dibuat (`ER_NO_SUCH_TABLE`), tabel dibuat otomatis sekali
 * lalu penyimpanan diulang agar redeploy hosting tidak gagal pada unggahan
 * pertama.
 */
export async function saveCoverBlob(
  filename: string,
  mimeType: string,
  data: Buffer
): Promise<void> {
  const sql =
    "INSERT INTO book_covers (filename, mime_type, data, byte_size) VALUES (?, ?, ?, ?)";
  const params = [filename, mimeType, data, data.length];

  try {
    await execute(sql, params);
  } catch (error) {
    if (!apakahTabelBelumAda(error)) throw error;
    await execute(DDL_BOOK_COVERS);
    await execute(sql, params);
  }
}

/**
 * Membaca biner sampul dari tabel `book_covers`.
 *
 * Mengembalikan `null` bila berkas tidak ada atau bila tabel belum dibuat
 * (agar pemanggil bisa fallback ke disk untuk berkas lama tanpa melempar).
 */
export async function readCoverBlob(filename: string): Promise<CoverBlob | null> {
  try {
    const baris = await query<BarisCover>(
      "SELECT mime_type, data FROM book_covers WHERE filename = ?",
      [filename]
    );
    if (baris.length === 0) return null;

    const { mime_type: mimeType, data } = baris[0];
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
    return { mimeType, data: buffer };
  } catch (error) {
    if (apakahTabelBelumAda(error)) return null;
    throw error;
  }
}

/**
 * Menghapus satu biner sampul dari tabel `book_covers`.
 *
 * Mengembalikan `false` bila baris tidak ada atau tabel belum dibuat.
 */
export async function deleteCoverBlob(filename: string): Promise<boolean> {
  try {
    const hasil = await execute("DELETE FROM book_covers WHERE filename = ?", [filename]);
    return hasil.affectedRows > 0;
  } catch (error) {
    if (apakahTabelBelumAda(error)) return false;
    throw error;
  }
}
