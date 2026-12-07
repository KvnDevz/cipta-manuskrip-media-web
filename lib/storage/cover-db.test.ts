import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { execute, closePool } from "@/lib/db/query";
import {
  DDL_BOOK_COVERS,
  saveCoverBlob,
  readCoverBlob,
  deleteCoverBlob,
} from "./cover-db";
// @ts-expect-error -- pure ESM helper script without .d.ts
import { charsetKolomWire } from "../../scripts/mysql-bridge-charset.mjs";

const NAMA_UJI = "5e8ec672-d21c-4601-95a7-deb74cadbf46.webp";

describe("cover-db (penyimpanan biner sampul di MySQL)", () => {
  beforeEach(async () => {
    await execute(DDL_BOOK_COVERS);
    await execute("DELETE FROM book_covers");
  });

  afterAll(async () => {
    await execute(DDL_BOOK_COVERS);
    await execute("DELETE FROM book_covers");
    await closePool();
  });

  it("menyimpan dan membaca kembali byte biner WebP secara utuh tanpa korup", async () => {
    // Memuat header WebP + seluruh rentang byte non-UTF-8 (0x00, 0x80..0xFF)
    // yang akan rusak bila ada lapisan yang salah mendekode BLOB sebagai teks.
    const biner = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x80, 0x81, 0xfe, 0xff,
      0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0xc3, 0x28, 0xa0, 0xa1,
    ]);

    await saveCoverBlob(NAMA_UJI, "image/webp", biner);

    const hasil = await readCoverBlob(NAMA_UJI);
    expect(hasil).not.toBeNull();
    expect(hasil?.mimeType).toBe("image/webp");
    expect(Buffer.isBuffer(hasil?.data)).toBe(true);
    expect(hasil?.data.equals(biner)).toBe(true);
  });

  it("mengembalikan null saat berkas tidak ditemukan di database", async () => {
    expect(await readCoverBlob("00000000-0000-0000-0000-000000000000.webp")).toBeNull();
  });

  it("menghapus berkas dan mengembalikan true sekali, lalu false pada percobaan kedua", async () => {
    await saveCoverBlob(NAMA_UJI, "image/webp", Buffer.from([0x52, 0x49, 0x46, 0x46]));

    expect(await deleteCoverBlob(NAMA_UJI)).toBe(true);
    expect(await readCoverBlob(NAMA_UJI)).toBeNull();
    expect(await deleteCoverBlob(NAMA_UJI)).toBe(false);
  });

  it("tahan terhadap ER_NO_SUCH_TABLE: baca -> null, hapus -> false, simpan -> auto-create lalu sukses", async () => {
    await execute("DROP TABLE IF EXISTS book_covers");

    expect(await readCoverBlob(NAMA_UJI)).toBeNull();
    expect(await deleteCoverBlob(NAMA_UJI)).toBe(false);

    const biner = Buffer.from([0x52, 0x49, 0x46, 0x46, 0xff, 0x00, 0xfe]);
    await saveCoverBlob(NAMA_UJI, "image/webp", biner);

    const terbaca = await readCoverBlob(NAMA_UJI);
    expect(terbaca).not.toBeNull();
    expect(terbaca?.data.equals(biner)).toBe(true);
  });
});

describe("charsetKolomWire (kompatibilitas MEDIUMBLOB di mysql-bridge)", () => {
  it("mempertahankan charset binary 63 untuk kolom BLOB/MEDIUMBLOB (type 252)", () => {
    expect(charsetKolomWire(252, 63)).toBe(63);
    expect(charsetKolomWire(250, 63)).toBe(63);
  });

  it("tetap menormalkan kolom TEXT/VARCHAR non-biner ke utf8mb4", () => {
    expect(charsetKolomWire(252, 45)).toBe(224);
    expect(charsetKolomWire(253, 0)).toBe(224);
    expect(charsetKolomWire(253, 255)).toBe(255);
  });

  it("memakai charset 63 untuk kolom non-string seperti INT/DECIMAL", () => {
    expect(charsetKolomWire(3, 63)).toBe(63);
    expect(charsetKolomWire(8, 0)).toBe(63);
  });
});
