import { describe, it, expect, vi } from "vitest";
import { STATE_BUKU_AWAL } from "@/app/admin/(terlindungi)/buku/form-state";
import type { AksiFormBuku, NilaiFormBuku, StateFormBuku } from "@/app/admin/(terlindungi)/buku/form-state";
import {
  COVER_MAX_BYTES_BAWAAN,
  validasiBerkasSampulKlien,
  selesaikanPesanSampul,
  apakahErrorNavigasiNext,
  buatAksiFormBukuKlien,
} from "./cover-client";

const NILAI_LENGKAP: NilaiFormBuku = {
  title: "Mengenal Filologi Nusantara",
  slug: "mengenal-filologi-nusantara",
  author: "Dr. Rina Wijaya",
  synopsis: "Pengantar metodologi suntingan teks manuskrip klasik.",
  publisherInfo: "CV Cipta Manuskrip Media",
  bookInfo: "Cetakan pertama, 240 halaman",
  status: "published",
  estimatedRelease: "",
  isbn: "978-623-0000-01-1",
  pricePrint: "95.000",
  priceEbook: "45.000",
  formatBuku: "Buku Cetak & E-Book",
  jenisBuku: "Nonfiksi",
  bahasa: "Bahasa Indonesia",
  ukuranBuku: "UNESCO 15.5 x 23 cm",
};

function buatFormData(nilai: NilaiFormBuku, berkas?: File): FormData {
  const data = new FormData();
  for (const [kunci, isi] of Object.entries(nilai)) {
    data.set(kunci, isi);
  }
  if (berkas !== undefined) {
    data.set("cover", berkas);
  }
  return data;
}

describe("validasiBerkasSampulKlien", () => {
  it("menerima berkas tepat di batas 5 MiB dan MIME sah", () => {
    expect(
      validasiBerkasSampulKlien(
        { size: COVER_MAX_BYTES_BAWAAN, type: "image/jpeg" },
        COVER_MAX_BYTES_BAWAAN
      )
    ).toBeNull();
    expect(
      validasiBerkasSampulKlien({ size: 256_000, type: "image/png" }, COVER_MAX_BYTES_BAWAAN)
    ).toBeNull();
    expect(
      validasiBerkasSampulKlien({ size: 128_000, type: "image/webp" }, COVER_MAX_BYTES_BAWAAN)
    ).toBeNull();
  });

  it("menolak berkas melebihi 5 MiB walau hanya 1 byte dan tidak menampilkan angka kontradiktif 5,0 MB", () => {
    const galatBatas = validasiBerkasSampulKlien(
      { size: COVER_MAX_BYTES_BAWAAN + 1, type: "image/jpeg" },
      COVER_MAX_BYTES_BAWAAN
    );
    expect(galatBatas).not.toBeNull();
    expect(galatBatas).toContain("5,1 MB");
    expect(galatBatas).not.toContain("5,0 MB");
    expect(galatBatas).toContain("5 MB");

    const galatDelapan = validasiBerkasSampulKlien(
      { size: 8 * 1024 * 1024, type: "image/png" },
      COVER_MAX_BYTES_BAWAAN
    );
    expect(galatDelapan).toContain("8,0 MB");
    expect(galatDelapan).toContain("5 MB");
  });

  it("menolak berkas berukuran 0 byte", () => {
    expect(validasiBerkasSampulKlien({ size: 0, type: "image/jpeg" })).toBe(
      "Berkas sampul kosong."
    );
  });

  it("menerima MIME kosong agar diperiksa decoder sharp di server", () => {
    expect(validasiBerkasSampulKlien({ size: 1024, type: "" })).toBeNull();
  });

  it("menolak MIME di luar JPEG, PNG, dan WebP", () => {
    expect(validasiBerkasSampulKlien({ size: 1024, type: "image/svg+xml" })).toBe(
      "Format sampul harus JPEG, PNG, atau WebP."
    );
    expect(validasiBerkasSampulKlien({ size: 1024, type: "application/pdf" })).toBe(
      "Format sampul harus JPEG, PNG, atau WebP."
    );
  });

  it("menghormati batas ukuran kustom dari COVER_MAX_BYTES", () => {
    const duaMb = 2 * 1024 * 1024;
    const galat = validasiBerkasSampulKlien({ size: 3 * 1024 * 1024, type: "image/jpeg" }, duaMb);
    expect(galat).toContain("3,0 MB");
    expect(galat).toContain("2 MB");
  });
});

describe("selesaikanPesanSampul", () => {
  it("menampilkan galat server saat klien belum memilih berkas pada percobaan ini", () => {
    expect(selesaikanPesanSampul(null, 1, "Sampul wajib diunggah.")).toBe("Sampul wajib diunggah.");
  });

  it("langsung membersihkan galat server ketika admin memilih berkas valid pada percobaan berjalan", () => {
    expect(
      selesaikanPesanSampul({ percobaan: 1, pesan: null }, 1, "Sampul wajib diunggah.")
    ).toBeUndefined();
  });

  it("menampilkan galat klien terbaru saat berkas yang dipilih tidak valid", () => {
    expect(
      selesaikanPesanSampul(
        { percobaan: 1, pesan: "Ukuran sampul (7,0 MB) melebihi batas 5 MB. Pilih berkas yang lebih kecil." },
        1,
        "Sampul wajib diunggah."
      )
    ).toContain("7,0 MB");
  });

  it("kembali menampilkan galat server baru ketika nomor percobaan bertambah", () => {
    expect(
      selesaikanPesanSampul({ percobaan: 1, pesan: null }, 2, "Dimensi gambar terlalu besar.")
    ).toBe("Dimensi gambar terlalu besar.");
  });
});

describe("apakahErrorNavigasiNext", () => {
  it("mengenali error kendali NEXT_REDIRECT dan NEXT_HTTP_ERROR_FALLBACK", () => {
    expect(apakahErrorNavigasiNext({ digest: "NEXT_REDIRECT;replace;/admin/buku;307;" })).toBe(true);
    expect(apakahErrorNavigasiNext({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" })).toBe(true);
  });

  it("mengembalikan false untuk error biasa dan nilai kosong", () => {
    expect(apakahErrorNavigasiNext(new Error("Body exceeded 6mb limit."))).toBe(false);
    expect(apakahErrorNavigasiNext(null)).toBe(false);
    expect(apakahErrorNavigasiNext(undefined)).toBe(false);
  });
});

describe("buatAksiFormBukuKlien", () => {
  it("menolak berkas > 5 MiB di klien tanpa memanggil Server Action dan menjaga seluruh 15 kolom teks", async () => {
    const aksiServer = vi.fn<AksiFormBuku>();
    const aksiKlien = buatAksiFormBukuKlien(aksiServer, COVER_MAX_BYTES_BAWAAN);

    const berkasBesar = new File(
      [new Uint8Array(6 * 1024 * 1024 + 512 * 1024)],
      "cover-jumbo.jpg",
      { type: "image/jpeg" }
    );
    const hasil = await aksiKlien(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP, berkasBesar));

    expect(aksiServer).not.toHaveBeenCalled();
    expect(hasil.errors.coverPath).toContain("6,5 MB");
    expect(hasil.errors.coverPath).toContain("5 MB");
    expect(hasil.nilai).toEqual(NILAI_LENGKAP);
    expect(hasil.percobaan).toBe(1);
    expect(hasil.ulangiSampul).toBe(true);
  });

  it("meneruskan ke Server Action ketika tidak ada berkas baru (size 0, mode edit) atau berkas sah", async () => {
    const responServer: StateFormBuku = {
      errors: { title: "Judul sudah ada" },
      nilai: NILAI_LENGKAP,
      percobaan: 1,
      ulangiSampul: false,
    };
    const aksiServer = vi.fn<AksiFormBuku>().mockResolvedValue(responServer);
    const aksiKlien = buatAksiFormBukuKlien(aksiServer, COVER_MAX_BYTES_BAWAAN);

    const kosong = new File([], "", { type: "application/octet-stream" });
    expect(await aksiKlien(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP, kosong))).toEqual(
      responServer
    );

    const kecil = new File([new Uint8Array(2048)], "cover.webp", { type: "image/webp" });
    expect(await aksiKlien(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP, kecil))).toEqual(
      responServer
    );
    expect(aksiServer).toHaveBeenCalledTimes(2);
  });

  it("tetap melempar ulang NEXT_REDIRECT dan NEXT_HTTP_ERROR_FALLBACK dari Server Action", async () => {
    const redirectErr = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/admin/buku;307;",
    });
    const aksiRedirect = buatAksiFormBukuKlien(vi.fn<AksiFormBuku>().mockRejectedValue(redirectErr));
    await expect(
      aksiRedirect(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP))
    ).rejects.toBe(redirectErr);

    const fallbackErr = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK"), {
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    const aksiFallback = buatAksiFormBukuKlien(vi.fn<AksiFormBuku>().mockRejectedValue(fallbackErr));
    await expect(
      aksiFallback(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP))
    ).rejects.toBe(fallbackErr);
  });

  it("menangkap error Body exceeded limit / 413 dan mengubahnya menjadi galat inline tanpa crash", async () => {
    const aksiServer = vi
      .fn<AksiFormBuku>()
      .mockRejectedValue(new Error("Body exceeded 6mb limit."));
    const aksiKlien = buatAksiFormBukuKlien(aksiServer, COVER_MAX_BYTES_BAWAAN);

    const kecil = new File([new Uint8Array(1024)], "cover.jpg", { type: "image/jpeg" });
    const hasil = await aksiKlien(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP, kecil));

    expect(hasil.errors.coverPath).toContain("5 MB");
    expect(hasil.nilai).toEqual(NILAI_LENGKAP);
    expect(hasil.percobaan).toBe(1);
    expect(hasil.ulangiSampul).toBe(true);
  });

  it("menangkap error unexpected response / gangguan jaringan menjadi errors.form tanpa menghilangkan input", async () => {
    const aksiServer = vi
      .fn<AksiFormBuku>()
      .mockRejectedValue(new Error("An unexpected response was received from the server."));
    const aksiKlien = buatAksiFormBukuKlien(aksiServer, COVER_MAX_BYTES_BAWAAN);

    const kecil = new File([new Uint8Array(1024)], "cover.jpg", { type: "image/jpeg" });
    const hasil = await aksiKlien(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP, kecil));

    expect(hasil.errors.form).toBeDefined();
    expect(hasil.errors.form).toContain("5 MB");
    expect(hasil.nilai).toEqual(NILAI_LENGKAP);
    expect(hasil.ulangiSampul).toBe(true);

    const aksiPutus = buatAksiFormBukuKlien(
      vi.fn<AksiFormBuku>().mockRejectedValue(new TypeError("Failed to fetch"))
    );
    const hasilPutus = await aksiPutus(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP));
    expect(hasilPutus.errors.form).toBeDefined();
    expect(hasilPutus.nilai).toEqual(NILAI_LENGKAP);
    expect(hasilPutus.ulangiSampul).toBe(false);
  });

  it("tidak menyalahkan kolom sampul saat error memuat kata 'limit' padahal tidak ada berkas sampul", async () => {
    const aksiLimitDb = buatAksiFormBukuKlien(
      vi.fn<AksiFormBuku>().mockRejectedValue(new Error("Connection pool limit reached"))
    );

    const hasil = await aksiLimitDb(STATE_BUKU_AWAL, buatFormData(NILAI_LENGKAP));

    expect(hasil.errors.coverPath).toBeUndefined();
    expect(hasil.errors.form).toBeDefined();
    expect(hasil.errors.form).not.toContain("Ukuran sampul");
    expect(hasil.nilai).toEqual(NILAI_LENGKAP);
    expect(hasil.ulangiSampul).toBe(false);
  });
});
