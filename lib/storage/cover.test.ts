import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { existsSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { execute, closePool } from "@/lib/db/query";
import { processAndSaveCover, deleteCoverFile } from "./cover";
import { readCoverBlob } from "./cover-db";
import { COVER_DIR } from "./path";

/**
 * Folder uji untuk memverifikasi fallback penghapusan berkas lama di disk
 * serta memastikan unggahan baru tidak lagi bergantung pada disk lokal.
 */
const DIR_UJI = path.join(process.cwd(), "storage", "covers-uji");

async function gambar(
  lebar: number,
  tinggi: number,
  format: "jpeg" | "png" | "webp" = "jpeg"
): Promise<Buffer> {
  const dasar = sharp({
    create: {
      width: lebar,
      height: tinggi,
      channels: 3,
      background: { r: 200, g: 100, b: 50 },
    },
  });
  return format === "jpeg" ? dasar.jpeg().toBuffer() : dasar.png().toBuffer();
}

async function metadata(buffer: Buffer) {
  return sharp(buffer).metadata();
}

/** Membaca biner sampul langsung dari tabel MySQL `book_covers`. */
async function bacaSampul(coverPath: string): Promise<Buffer> {
  const tersimpan = await readCoverBlob(path.basename(coverPath));
  if (tersimpan === null) {
    throw new Error(`Sampul tidak ditemukan di tabel book_covers: ${coverPath}`);
  }
  return tersimpan.data;
}

describe("processAndSaveCover", () => {
  beforeEach(async () => {
    await execute("DELETE FROM book_covers");
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    process.env.COVER_DIR = "storage/covers-uji";
  });

  afterAll(async () => {
    await execute("DELETE FROM book_covers");
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    delete process.env.COVER_DIR;
    await closePool();
  });

  it("menyimpan biner WebP ke tabel MySQL book_covers tanpa menulis berkas ke disk lokal", async () => {
    const hasil = await processAndSaveCover(await gambar(100, 150), "image/jpeg");

    expect(hasil.ok).toBe(true);
    if (!hasil.ok) return;

    const tersimpan = await readCoverBlob(path.basename(hasil.coverPath));
    expect(tersimpan).not.toBeNull();
    expect(tersimpan?.mimeType).toBe("image/webp");
    expect((await metadata(tersimpan!.data)).format).toBe("webp");
    expect(existsSync(path.join(DIR_UJI, path.basename(hasil.coverPath)))).toBe(false);
  });

  it("menyimpan sebagai WebP dengan nama acak, bukan nama dari pengunggah", async () => {
    const hasil = await processAndSaveCover(await gambar(100, 150), "image/jpeg");

    expect(hasil.ok).toBe(true);
    if (!hasil.ok) return;
    expect(hasil.coverPath).toMatch(new RegExp(`^${COVER_DIR}/[0-9a-f-]{36}\\.webp$`));
    expect(await readCoverBlob(path.basename(hasil.coverPath))).not.toBeNull();
  });

  /**
   * Nama logis di database tidak boleh bergantung pada konfigurasi lingkungan.
   */
  it("menyimpan nama logis yang sama meski COVER_DIR berbeda", async () => {
    const pertama = await processAndSaveCover(await gambar(100, 150), "image/jpeg");

    process.env.COVER_DIR = "storage/covers-uji-lain";
    try {
      const kedua = await processAndSaveCover(await gambar(100, 150), "image/jpeg");

      expect(pertama.ok && kedua.ok).toBe(true);
      if (!pertama.ok || !kedua.ok) return;

      const subfolder = (p: string) => p.slice(0, p.lastIndexOf("/"));
      expect(subfolder(kedua.coverPath)).toBe(subfolder(pertama.coverPath));
      expect(await readCoverBlob(path.basename(kedua.coverPath))).not.toBeNull();
    } finally {
      process.env.COVER_DIR = "storage/covers-uji";
    }
  });

  it("menerima JPEG, PNG, dan WebP", async () => {
    for (const format of ["jpeg", "png"] as const) {
      const hasil = await processAndSaveCover(await gambar(100, 150, format), `image/${format}`);
      expect(hasil.ok, `format ${format} seharusnya diterima`).toBe(true);
    }

    const webp = await sharp(await gambar(100, 150)).webp().toBuffer();
    expect((await processAndSaveCover(webp, "image/webp")).ok).toBe(true);
  });

  it("menolak berkas yang bukan gambar meski MIME-nya mengaku gambar", async () => {
    const bukanGambar = Buffer.from("<html><body>bukan gambar</body></html>");

    const hasil = await processAndSaveCover(bukanGambar, "image/jpeg");

    expect(hasil.ok).toBe(false);
    if (!hasil.ok) expect(hasil.error).toBeDefined();
  });

  it("menolak SVG yang menyamar sebagai gambar raster", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    );

    expect((await processAndSaveCover(svg, "image/svg+xml")).ok).toBe(false);
    expect((await processAndSaveCover(svg, "image/png")).ok).toBe(false);
  });

  it("menolak MIME yang tidak diizinkan tanpa memproses berkasnya", async () => {
    const hasil = await processAndSaveCover(await gambar(100, 150), "application/pdf");

    expect(hasil.ok).toBe(false);
    if (!hasil.ok) expect(hasil.error).toContain("JPEG");
  });

  it("menerima gambar JPEG/WebP sah saat MIME kosong dan tetap menolak non-gambar/SVG saat MIME kosong", async () => {
    const jpegSah = await processAndSaveCover(await gambar(100, 150, "jpeg"), "");
    expect(jpegSah.ok).toBe(true);

    const webpBuf = await sharp(await gambar(100, 150)).webp().toBuffer();
    const webpSah = await processAndSaveCover(webpBuf, "");
    expect(webpSah.ok).toBe(true);

    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    );
    expect((await processAndSaveCover(svg, "")).ok).toBe(false);
    expect((await processAndSaveCover(Buffer.from("<html>bukan gambar</html>"), "")).ok).toBe(
      false
    );
  });

  it("menolak berkas melebihi batas 5 MiB sebelum memproses", async () => {
    const terlaluBesar = Buffer.alloc(5 * 1024 * 1024 + 1);

    const hasil = await processAndSaveCover(terlaluBesar, "image/jpeg");

    expect(hasil.ok).toBe(false);
    if (!hasil.ok) expect(hasil.error).toContain("5 MB");
  });

  it("menolak gambar dengan jumlah piksel tidak wajar meski berkasnya kecil", async () => {
    const bom = await sharp({
      create: {
        width: 10000,
        height: 6000,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .jpeg({ quality: 10 })
      .toBuffer();

    expect(bom.length).toBeLessThan(5 * 1024 * 1024);

    const hasil = await processAndSaveCover(bom, "image/jpeg");

    expect(hasil.ok).toBe(false);
    if (!hasil.ok) expect(hasil.error).toContain("piksel");
  });

  it("memperkecil sisi terpanjang menjadi maksimal 1600px", async () => {
    const hasil = await processAndSaveCover(await gambar(3000, 2000), "image/jpeg");

    expect(hasil.ok).toBe(true);
    if (!hasil.ok) return;

    const keluaran = await metadata(await bacaSampul(hasil.coverPath));
    expect(keluaran.width).toBe(1600);
    expect(keluaran.height).toBeLessThanOrEqual(1600);
  });

  it("tidak memperbesar gambar yang lebih kecil dari 1600px", async () => {
    const hasil = await processAndSaveCover(await gambar(300, 450), "image/jpeg");

    expect(hasil.ok).toBe(true);
    if (!hasil.ok) return;

    const keluaran = await metadata(await bacaSampul(hasil.coverPath));
    expect(keluaran.width).toBe(300);
    expect(keluaran.height).toBe(450);
  });

  it("mempertahankan rasio gambar saat diperkecil", async () => {
    const hasil = await processAndSaveCover(await gambar(3200, 1600), "image/jpeg");

    expect(hasil.ok).toBe(true);
    if (!hasil.ok) return;

    const keluaran = await metadata(await bacaSampul(hasil.coverPath));
    expect(keluaran.width).toBe(1600);
    expect(keluaran.height).toBe(800);
  });

  it("menghasilkan nama berbeda untuk dua unggahan berkas yang sama", async () => {
    const berkas = await gambar(100, 150);

    const a = await processAndSaveCover(berkas, "image/jpeg");
    const b = await processAndSaveCover(berkas, "image/jpeg");

    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.coverPath).not.toBe(b.coverPath);
  });
});

describe("deleteCoverFile", () => {
  beforeEach(async () => {
    await execute("DELETE FROM book_covers");
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    mkdirSync(DIR_UJI, { recursive: true });
    process.env.COVER_DIR = "storage/covers-uji";
  });

  afterAll(async () => {
    await execute("DELETE FROM book_covers");
    rmSync(DIR_UJI, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    delete process.env.COVER_DIR;
    await closePool();
  });

  it("menghapus sampul yang tersimpan di MySQL book_covers dan melaporkan berhasil", async () => {
    const disimpan = await processAndSaveCover(await gambar(100, 150), "image/jpeg");
    if (!disimpan.ok) throw new Error("gagal menyiapkan berkas");

    const nama = path.basename(disimpan.coverPath);
    expect(await readCoverBlob(nama)).not.toBeNull();

    expect(await deleteCoverFile(disimpan.coverPath)).toBe(true);
    expect(await readCoverBlob(nama)).toBeNull();
  });

  it("tetap menghapus berkas lama yang hanya ada di disk lokal sebagai fallback", async () => {
    const namaLama = "5e8ec672-d21c-4601-95a7-deb74cadbf46.webp";
    const penuh = path.join(DIR_UJI, namaLama);
    writeFileSync(penuh, "sampul-lama-di-disk");

    expect(await deleteCoverFile(`covers/${namaLama}`)).toBe(true);
    expect(existsSync(penuh)).toBe(false);
  });

  it("melaporkan gagal ketika berkas sudah tidak ada, tanpa melempar", async () => {
    expect(await deleteCoverFile("covers/00000000-0000-0000-0000-000000000000.webp")).toBe(false);
  });

  it("menolak path yang mencoba keluar dari folder sampul", async () => {
    const berkasPenting = path.join(process.cwd(), "public", "penting.txt");
    writeFileSync(berkasPenting, "jangan dihapus");

    try {
      expect(await deleteCoverFile("../penting.txt")).toBe(false);
      expect(await deleteCoverFile("covers-uji/../../package.json")).toBe(false);
      expect(existsSync(berkasPenting)).toBe(true);
    } finally {
      rmSync(berkasPenting, { force: true });
    }
  });

  it("menolak path kosong", async () => {
    expect(await deleteCoverFile("")).toBe(false);
    expect(await deleteCoverFile("   ")).toBe(false);
  });
});
