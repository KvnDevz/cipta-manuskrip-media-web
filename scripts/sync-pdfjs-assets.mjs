/**
 * Menyalin aset runtime PDF.js dari `node_modules/pdfjs-dist` ke
 * `public/pdfjs/` supaya pembaca PDF berjalan sepenuhnya dari aset lokal —
 * tanpa CDN, sesuai batasan jaringan hosting dan lingkungan CI.
 *
 * Jalankan ulang setiap kali `pdfjs-dist` di-upgrade:
 *
 *     npm run pdfjs:sync
 *
 * Berkas hasil salinan di-commit ke repo agar build hosting tidak perlu
 * langkah tambahan.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const akar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sumber = path.join(akar, "node_modules", "pdfjs-dist");
const tujuan = path.join(akar, "public", "pdfjs");

/** Berkas tunggal yang disalin langsung. */
const berkas = ["build/pdf.worker.min.mjs"];

/** Folder yang disalin utuh (dipakai pdf.js sesuai opsi getDocument). */
const folder = ["standard_fonts", "cmaps", "wasm", "image_decoders"];

await rm(tujuan, { recursive: true, force: true });
await mkdir(tujuan, { recursive: true });

for (const nama of berkas) {
  await cp(path.join(sumber, nama), path.join(tujuan, path.basename(nama)));
}

// Salinan ber-ekstensi `.js` untuk worker — satu-satunya berkas pdf.js yang
// DIEKSEKUSI peramban (module worker), jadi satu-satunya yang peka MIME.
// CDN hosting (Hostinger hcdn) menyajikan `.mjs` sebagai `text/plain`, dan
// peramban menolak module worker/import dengan MIME non-JS — pembaca PDF
// gagal total dengan pesan "Dokumen gagal dimuat". Ekstensi `.js` mendapat
// `application/x-javascript` yang sah di host yang sama; isinya identik.
await cp(
  path.join(sumber, berkas[0]),
  path.join(tujuan, path.basename(berkas[0]).replace(/\.mjs$/, ".js"))
);

for (const nama of folder) {
  await cp(path.join(sumber, nama), path.join(tujuan, nama), { recursive: true });
}

console.log(`Aset PDF.js tersalin ke ${path.relative(akar, tujuan)}/`);
