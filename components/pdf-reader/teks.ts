/**
 * Pencarian teks dan pembongkaran daftar isi (outline) untuk pembaca PDF.
 *
 * Semua fungsi murni terhadap objek `PDFDocumentProxy` dari pdf.js — tidak
 * menyentuh DOM, sehingga mudah diuji dan dipakai ulang.
 */
import type { PDFDocumentProxy } from "pdfjs-dist";

/** Kotak dalam ruang PDF (skala 1, tanpa rotasi) — satuan titik PDF. */
export type Kotak = { x: number; y: number; w: number; h: number };

/** Satu kecocokan kata kunci pada satu halaman. */
export type Cocok = {
  halaman: number;
  kotak: Kotak;
  cuplikan: string;
};

/** Entri daftar isi; `halaman` null bila tujuan tidak dapat dipetakan. */
export type EntriIsi = {
  judul: string;
  halaman: number | null;
  anak: EntriIsi[];
};

/** Cari `q` (tanpa memedulikan huruf besar/kecil) di seluruh halaman. */
export async function cariTeks(doc: PDFDocumentProxy, q: string): Promise<Cocok[]> {
  const kata = q.trim().toLocaleLowerCase("id");
  if (!kata) return [];

  const hasil: Cocok[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const halaman = await doc.getPage(n);
    const isi = await halaman.getTextContent();
    for (const mentah of isi.items) {
      if (!("str" in mentah) || typeof mentah.str !== "string" || !mentah.str) continue;
      const item = mentah;
      const teks = item.str;
      const rendah = teks.toLocaleLowerCase("id");
      let mulai = rendah.indexOf(kata);
      while (mulai !== -1) {
        const panjang = kata.length;
        const total = item.width || 0;
        const x = (item.transform?.[4] ?? 0) + total * (mulai / teks.length);
        const w = Math.max(total * (panjang / teks.length), 2);
        const h = item.height || Math.abs(item.transform?.[3] ?? 10) || 10;
        const y = (item.transform?.[5] ?? 0) - h * 0.92;
        const a = Math.max(0, mulai - 30);
        const b = Math.min(teks.length, mulai + panjang + 36);
        hasil.push({
          halaman: n,
          kotak: { x, y, w, h: h * 1.12 },
          cuplikan: (a > 0 ? "…" : "") + teks.slice(a, b).trim() + (b < teks.length ? "…" : ""),
        });
        mulai = rendah.indexOf(kata, mulai + panjang);
      }
    }
  }
  return hasil;
}

/** Baca outline PDF menjadi daftar entri berjenjang dengan nomor halaman. */
export async function muatIsi(doc: PDFDocumentProxy): Promise<EntriIsi[]> {
  const daftar = await doc.getOutline();
  if (!daftar?.length) return [];

  const bangun = async (items: NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>): Promise<EntriIsi[]> => {
    const entri: EntriIsi[] = [];
    for (const it of items) {
      let halaman: number | null = null;
      try {
        const tujuan = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
        if (tujuan?.[0]) halaman = (await doc.getPageIndex(tujuan[0])) + 1;
      } catch {
        halaman = null;
      }
      entri.push({
        judul: it.title?.trim() || "Tanpa judul",
        halaman,
        anak: it.items?.length ? await bangun(it.items as never) : [],
      });
    }
    return entri;
  };

  return bangun(daftar);
}
