import type {
  AksiFormBuku,
  NilaiFormBuku,
  StateFormBuku,
} from "@/app/admin/(terlindungi)/buku/form-state";

/** Batas ukuran berkas sampul bawaan (5 MiB), selaras dengan `COVER_MAX_BYTES`. */
export const COVER_MAX_BYTES_BAWAAN = 5 * 1024 * 1024;

export const MIME_SAMPUL_DIIZINKAN: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const POLA_GALAT_BATAS_BODY =
  /\b(413|body\s+exceeded|too\s+large|payload|(?:body|size|payload|request|content|upload)\s*limit)\b/i;

function batasDalamMb(maxBytes: number): number {
  return Math.max(1, Math.round(maxBytes / (1024 * 1024)));
}

function ukuranDalamMbTeks(bytes: number): string {
  // Bulatkan ke atas per 0,1 MB agar berkas tepat di atas batas (mis. 5.242.881 byte)
  // tampil sebagai "5,1 MB", tidak pernah kontradiktif "5,0 MB melebihi batas 5 MB".
  const dibulatkanAtas = Math.ceil((bytes / (1024 * 1024)) * 10) / 10;
  return dibulatkanAtas.toFixed(1).replace(".", ",");
}

/**
 * Validasi berkas sampul di sisi klien sebelum dikirim ke Server Action.
 *
 * Mencegah berkas > 5 MiB dikirim melewati `serverActions.bodySizeLimit`
 * Next.js atau batas body reverse proxy yang memicu HTTP 413/500 dan
 * menjatuhkan halaman admin sebelum validasi server sempat berjalan.
 *
 * MIME kosong tetap diloloskan di klien karena sebagian browser/OS tidak
 * selalu mengisi `file.type`; validasi decoder `sharp` di server tetap menjadi
 * otoritas akhir.
 */
export function validasiBerkasSampulKlien(
  berkas: { size: number; type: string },
  maxBytes: number = COVER_MAX_BYTES_BAWAAN
): string | null {
  if (berkas.size === 0) {
    return "Berkas sampul kosong.";
  }

  if (berkas.size > maxBytes) {
    return `Ukuran sampul (${ukuranDalamMbTeks(berkas.size)} MB) melebihi batas ${batasDalamMb(maxBytes)} MB. Pilih berkas yang lebih kecil.`;
  }

  const mime = berkas.type.trim().toLowerCase();
  if (mime !== "" && !MIME_SAMPUL_DIIZINKAN.has(mime)) {
    return "Format sampul harus JPEG, PNG, atau WebP.";
  }

  return null;
}

export type StatusSampulKlien = {
  percobaan: number;
  pesan: string | null;
} | null;

/**
 * Menentukan pesan galat sampul yang tampil di formulir.
 *
 * Ketika admin memilih berkas valid pada percobaan berjalan (`pesan: null`),
 * galat server lama (mis. "Sampul wajib diunggah.") langsung dibersihkan tanpa
 * menunggu pengiriman ulang. Begitu percobaan bertambah dari aksi berikutnya,
 * galat server baru kembali menjadi acuan.
 */
export function selesaikanPesanSampul(
  statusKlien: StatusSampulKlien,
  percobaanAktif: number,
  galatServer: string | undefined
): string | undefined {
  if (statusKlien !== null && statusKlien.percobaan === percobaanAktif) {
    return statusKlien.pesan ?? undefined;
  }
  return galatServer;
}

/**
 * Mengenali error kendali navigasi Next.js (`redirect()`, `notFound()`, dll.)
 * agar wrapper klien selalu melempar ulang dan tidak menelannya sebagai galat.
 */
export function apakahErrorNavigasiNext(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("digest" in error)) {
    return false;
  }
  const digest = (error as { digest?: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))
  );
}

function apakahGalatBatasBody(error: unknown): boolean {
  const pesan = error instanceof Error ? error.message : String(error ?? "");
  return POLA_GALAT_BATAS_BODY.test(pesan);
}

/**
 * Menerjemahkan galat transport/Server Action tak terduga menjadi pesan yang
 * dapat ditindaklanjuti admin tanpa meruntuhkan halaman.
 */
export function pesanGalatUnggahKlien(
  error: unknown,
  maxBytes: number = COVER_MAX_BYTES_BAWAAN,
  adaSampul: boolean = false
): string {
  const batasMb = batasDalamMb(maxBytes);

  if (adaSampul && apakahGalatBatasBody(error)) {
    return `Ukuran sampul melebihi batas ${batasMb} MB. Pilih berkas yang lebih kecil.`;
  }

  if (adaSampul) {
    return `Gagal mengirim data buku ke server. Pastikan ukuran sampul tidak melebihi ${batasMb} MB dan koneksi stabil, lalu coba lagi.`;
  }

  return "Gagal menghubungi server. Periksa koneksi Anda, lalu coba simpan lagi.";
}

function bacaTeksKlien(data: FormData, kunci: string): string {
  const nilai = data.get(kunci);
  return typeof nilai === "string" ? nilai : "";
}

function bacaNilaiKlien(data: FormData): NilaiFormBuku {
  return {
    title: bacaTeksKlien(data, "title"),
    slug: bacaTeksKlien(data, "slug"),
    author: bacaTeksKlien(data, "author"),
    synopsis: bacaTeksKlien(data, "synopsis"),
    publisherInfo: bacaTeksKlien(data, "publisherInfo"),
    bookInfo: bacaTeksKlien(data, "bookInfo"),
    status: bacaTeksKlien(data, "status"),
    estimatedRelease: bacaTeksKlien(data, "estimatedRelease"),
    isbn: bacaTeksKlien(data, "isbn"),
    pricePrint: bacaTeksKlien(data, "pricePrint"),
    priceEbook: bacaTeksKlien(data, "priceEbook"),
    formatBuku: bacaTeksKlien(data, "formatBuku"),
    jenisBuku: bacaTeksKlien(data, "jenisBuku"),
    bahasa: bacaTeksKlien(data, "bahasa"),
    ukuranBuku: bacaTeksKlien(data, "ukuranBuku"),
  };
}

/**
 * Membungkus Server Action formulir buku dengan validasi sampul pra-kirim dan
 * penangkap galat transport agar halaman admin tidak crash dan seluruh isian
 * teks tetap utuh.
 */
export function buatAksiFormBukuKlien(
  action: AksiFormBuku,
  maxBytes: number = COVER_MAX_BYTES_BAWAAN
): AksiFormBuku {
  return async (sebelumnya: StateFormBuku, data: FormData): Promise<StateFormBuku> => {
    const nilai = bacaNilaiKlien(data);
    const percobaan = sebelumnya.percobaan + 1;

    const berkas = data.get("cover");
    const adaSampul = berkas instanceof File && berkas.size > 0;

    if (adaSampul) {
      const galatSampul = validasiBerkasSampulKlien(berkas, maxBytes);
      if (galatSampul !== null) {
        return {
          errors: { coverPath: galatSampul },
          nilai,
          percobaan,
          ulangiSampul: true,
        };
      }
    }

    try {
      return await action(sebelumnya, data);
    } catch (error) {
      if (apakahErrorNavigasiNext(error)) {
        throw error;
      }

      const pesan = pesanGalatUnggahKlien(error, maxBytes, adaSampul);
      const errors: Record<string, string> =
        adaSampul && apakahGalatBatasBody(error) ? { coverPath: pesan } : { form: pesan };

      return {
        errors,
        nilai,
        percobaan,
        ulangiSampul: adaSampul,
      };
    }
  };
}
