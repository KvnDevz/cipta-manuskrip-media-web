/**
 * Penentu charset wire MySQL untuk `scripts/mysql-bridge.mjs`.
 *
 * Dipisahkan sebagai modul murni agar dapat diuji tanpa menjalankan server TCP
 * pada port 3306.
 *
 * MySQL memakai tipe `252` (`MYSQL_TYPE_BLOB`) baik untuk `TEXT` maupun
 * `BLOB`/`MEDIUMBLOB`; pembedanya adalah `charset === 63` (binary). Tanpa
 * pengecualian untuk `charset === 63`, kolom `MEDIUMBLOB` tertimpa menjadi
 * `224` (`utf8mb4`) sehingga `mysql2` mendekode byte biner WebP sebagai UTF-8
 * dan merusak isi gambarnya.
 */
const TIPES_STRING = new Set([15, 254, 253, 252, 245, 247, 13, 255, 246]);

export function charsetKolomWire(tipe, charset) {
  if (charset === 63) return 63;
  if (!TIPES_STRING.has(tipe)) return 63;
  return charset > 100 ? charset : 224;
}
