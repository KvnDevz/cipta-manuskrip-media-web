import type { Metadata } from "next";
import { PdfReader } from "@/components/pdf-reader/PdfReader";

/**
 * Halaman pembaca PDF (`/baca`) — pratinjau penuh untuk repository naskah.
 *
 * Sengaja berada DI LUAR route group `(publik)`: pembaca memakai seluruh
 * viewport (tanpa header/footer situs) agar pengalaman membaca seperti
 * aplikasi. Berkas contoh dihasilkan `npm run pdf:contoh`; database belum
 * dipakai di halaman ini sehingga tetap hidup walau MySQL sedang kosong.
 */
export const metadata: Metadata = {
  title: "Baca — Jejak Cahaya di Balik Kabut",
  description:
    "Pratinjau pembaca PDF CV Cipta Manuskrip Media: gulir halaman, daftar isi, pencarian teks, sorotan, dan mode malam — langsung di peramban tanpa mengunduh.",
};

const CONTOH = {
  src: "/samples/jejak-cahaya.pdf",
  judul: "Jejak Cahaya di Balik Kabut",
  penulis: "Ayu Larasati",
  berkasNama: "jejak-cahaya-contoh.pdf",
};

export default function PageBaca() {
  return <PdfReader {...CONTOH} />;
}
