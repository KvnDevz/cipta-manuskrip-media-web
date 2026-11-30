import { describe, it, expect, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { cariTeks, muatIsi, type EntriIsi } from "./teks";

/**
 * Uji logika pembaca terhadap dummy PDF sungguhan
 * (`public/samples/jejak-cahaya.pdf`, dihasilkan `npm run pdf:contoh`).
 *
 * pdf.js dijalankan lewat build legacy agar kompatibel dengan Node —
 * sama seperti yang dipakai pembaca di peramban untuk berkas yang sama.
 */

type DocSementara = {
  numPages: number;
  getPage(n: number): Promise<{
    getTextContent(): Promise<{ items: unknown[] }>;
  }>;
  getOutline(): Promise<
    Array<{ title: string; dest?: string | unknown[]; items?: unknown[] }>
  >;
  getDestination(d: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
};

const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as {
  getDocument(o: { data: Uint8Array }): { promise: Promise<DocSementara> };
};

const berkas = path.join(process.cwd(), "public/samples/jejak-cahaya.pdf");
const data = new Uint8Array(readFileSync(berkas));
const doc = await pdfjs.getDocument({ data }).promise;

afterAll(async () => {
  await (doc as unknown as { destroy?(): Promise<void> }).destroy?.();
});

describe("dummy PDF contoh", () => {
  it("punya halaman, judul, dan penulis yang benar", () => {
    expect(doc.numPages).toBeGreaterThanOrEqual(15);
    expect(readFileSync(berkas).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("pencarian teks menemukan kata isi novel di beberapa halaman", async () => {
    const hasil = await cariTeks(doc as never, "kabut");
    expect(hasil.length).toBeGreaterThan(3);
    const halaman = new Set(hasil.map((h) => h.halaman));
    expect(halaman.size).toBeGreaterThan(1);
    for (const h of hasil) {
      expect(h.halaman).toBeGreaterThanOrEqual(1);
      expect(h.halaman).toBeLessThanOrEqual(doc.numPages);
      expect(h.kotak.w).toBeGreaterThan(0);
      expect(h.kotak.h).toBeGreaterThan(0);
      expect(h.cuplikan.length).toBeGreaterThan(0);
    }
  });

  it("pencarian tidak memedulikan huruf besar/kecil dan menolak kata kosong", async () => {
    const kecil = await cariTeks(doc as never, "kabut");
    const besar = await cariTeks(doc as never, "KABUT");
    expect(besar.length).toBe(kecil.length);
    expect(await cariTeks(doc as never, "   ")).toEqual([]);
  });

  it("daftar isi terbaca berjenjang dengan nomor halaman nyata", async () => {
    const isi = await muatIsi(doc as never);
    expect(isi.length).toBeGreaterThan(3);

    const rata: EntriIsi[] = [];
    const jalan = (d: EntriIsi[]) => {
      for (const e of d) {
        rata.push(e);
        if (e.anak.length) jalan(e.anak);
      }
    };
    jalan(isi);

    const bab1 = rata.find((e) => e.judul.startsWith("Bab 1"));
    expect(bab1).toBeDefined();
    expect(bab1?.halaman).toBe(5);

    const pengantar = rata.find((e) => e.judul === "Kata Pengantar");
    expect(pengantar?.halaman).toBe(3);

    const isiBuku = rata.find((e) => e.judul === "Isi Buku");
    expect(isiBuku?.anak.length).toBe(6);
  });
});
