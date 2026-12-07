import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { execute, closePool } from "@/lib/db/query";
import { saveCoverBlob, readCoverBlob } from "@/lib/storage/cover-db";
import { processAndSaveCover, deleteCoverFile } from "@/lib/storage/cover";
import { GET } from "./route";

/**
 * Sampul disajikan lewat route handler dari tabel MySQL `book_covers` (tahan
 * redeploy GitHub di hosting tanpa volume persisten), dengan fallback baca
 * disk lokal untuk berkas lama sebelum migrasi.
 */

const DIR_UJI = path.join(process.cwd(), "storage", "covers-uji-rute");

const NAMA = "5e8ec672-d21c-4601-95a7-deb74cadbf46.webp";

function konteks(berkas: string) {
  return { params: Promise.resolve({ berkas }) };
}

function tulis(nama: string, isi: string): void {
  writeFileSync(path.join(DIR_UJI, nama), isi);
}

async function gambarContoh(): Promise<Buffer> {
  return sharp({
    create: { width: 120, height: 180, channels: 3, background: { r: 9, g: 103, b: 125 } },
  })
    .jpeg()
    .toBuffer();
}

describe("route sampul", () => {
  beforeEach(async () => {
    await execute("DELETE FROM book_covers");
    process.env.COVER_DIR = "storage/covers-uji-rute";
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    mkdirSync(DIR_UJI, { recursive: true });
  });

  afterAll(async () => {
    await execute("DELETE FROM book_covers");
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    delete process.env.COVER_DIR;
    await closePool();
  });

  it("menyajikan sampul dari tabel MySQL book_covers dengan header cache immutable", async () => {
    const biner = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x80, 0xff, 0x57, 0x45, 0x42, 0x50]);
    await saveCoverBlob(NAMA, "image/webp", biner);

    const respons = await GET(new Request(`http://localhost/covers/${NAMA}`), konteks(NAMA));

    expect(respons.status).toBe(200);
    expect(respons.headers.get("content-type")).toBe("image/webp");
    expect(respons.headers.get("content-length")).toBe(String(biner.length));
    expect(respons.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await respons.arrayBuffer()).equals(biner)).toBe(true);
  });

  it("tetap menyajikan sampul 200 meski folder storage di disk dihapus total (simulasi redeploy GitHub)", async () => {
    const disimpan = await processAndSaveCover(await gambarContoh(), "image/jpeg");
    expect(disimpan.ok).toBe(true);
    if (!disimpan.ok) return;

    const namaBerkas = path.basename(disimpan.coverPath);
    const dariDb = await readCoverBlob(namaBerkas);
    expect(dariDb).not.toBeNull();

    // Simulasi redeploy container baru: seluruh folder sampul lokal lenyap.
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    expect(existsSync(DIR_UJI)).toBe(false);

    const respons = await GET(
      new Request(`http://localhost/covers/${namaBerkas}`),
      konteks(namaBerkas)
    );
    expect(respons.status).toBe(200);
    expect(respons.headers.get("content-type")).toBe("image/webp");
    const isi = Buffer.from(await respons.arrayBuffer());
    expect(isi.equals(dariDb!.data)).toBe(true);
    expect((await sharp(isi).metadata()).format).toBe("webp");

    // Setelah dihapus via deleteCoverFile, route kembali 404.
    expect(await deleteCoverFile(disimpan.coverPath)).toBe(true);
    const sesudahHapus = await GET(
      new Request(`http://localhost/covers/${namaBerkas}`),
      konteks(namaBerkas)
    );
    expect(sesudahHapus.status).toBe(404);
  });

  it("menyajikan berkas lama dari disk sebagai fallback dengan tipe dan isi yang benar", async () => {
    tulis(NAMA, "isi-sampul");

    const respons = await GET(new Request(`http://localhost/covers/${NAMA}`), konteks(NAMA));

    expect(respons.status).toBe(200);
    expect(respons.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await respons.arrayBuffer()).toString()).toBe("isi-sampul");
  });

  it("membaca sumber penyimpanan saat permintaan datang, bukan saat modul dimuat", async () => {
    const baru = "11111111-2222-3333-4444-555555555555.webp";

    const sebelum = await GET(new Request("http://localhost/covers"), konteks(baru));
    expect(sebelum.status).toBe(404);

    await saveCoverBlob(baru, "image/webp", Buffer.from("ditulis-saat-runtime"));

    const sesudah = await GET(new Request("http://localhost/covers"), konteks(baru));
    expect(sesudah.status).toBe(200);
    expect(Buffer.from(await sesudah.arrayBuffer()).toString()).toBe("ditulis-saat-runtime");
  });

  it("tetap menyajikan sampul fallback disk meski foldernya berada di luar folder aplikasi", async () => {
    const luar = path.join(process.cwd(), "..", "covers-uji-luar");
    rmSync(luar, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    mkdirSync(luar, { recursive: true });
    writeFileSync(path.join(luar, NAMA), "di-luar-aplikasi");

    process.env.COVER_DIR = luar;
    try {
      const respons = await GET(new Request("http://localhost/covers"), konteks(NAMA));

      expect(respons.status).toBe(200);
      expect(Buffer.from(await respons.arrayBuffer()).toString()).toBe("di-luar-aplikasi");
    } finally {
      delete process.env.COVER_DIR;
      rmSync(luar, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it("menolak nama yang mencoba keluar dari folder sampul", async () => {
    expect(existsSync(path.join(process.cwd(), "package.json"))).toBe(true);

    const jahat = [
      "../package.json",
      "../../package.json",
      "..%2Fpackage.json",
      "%2e%2e%2fpackage.json",
      "....//package.json",
      "..\\package.json",
      "C:\\Windows\\win.ini",
      "/etc/passwd",
      "storage/covers-uji-rute/" + NAMA,
    ];

    for (const nama of jahat) {
      const respons = await GET(new Request("http://localhost/covers"), konteks(nama));
      expect(respons.status, `nama ${nama} seharusnya ditolak`).toBe(404);
    }
  });

  it("tidak menyajikan berkas lain meski berada di folder yang sama", async () => {
    tulis("catatan.txt", "jangan disajikan");
    tulis("sampul.webp", "bukan nama yang kita tulis");
    tulis(NAMA.replace(/\.webp$/, ".jpg"), "ekstensi lain");

    for (const nama of ["catatan.txt", "sampul.webp", NAMA.replace(/\.webp$/, ".jpg")]) {
      const respons = await GET(new Request("http://localhost/covers"), konteks(nama));
      expect(respons.status, `nama ${nama} seharusnya ditolak`).toBe(404);
    }
  });

  it("mengembalikan 404 tanpa melempar ketika folder sampul belum ada dan baris DB kosong", async () => {
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });

    const respons = await GET(new Request("http://localhost/covers"), konteks(NAMA));

    expect(respons.status).toBe(404);
  });

  it("memberi tahu peramban bahwa isi satu URL tidak pernah berubah", async () => {
    tulis(NAMA, "isi-sampul");

    const respons = await GET(new Request("http://localhost/covers"), konteks(NAMA));

    expect(respons.headers.get("cache-control")).toContain("immutable");
  });
});
