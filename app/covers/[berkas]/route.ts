import { readFile } from "node:fs/promises";
import path from "node:path";
import { readCoverBlob } from "@/lib/storage/cover-db";
import { dirSampul, namaSampulSah } from "@/lib/storage/path";

/**
 * Penyaji berkas sampul.
 *
 * Sampul utama disimpan sebagai biner WebP di tabel MySQL `book_covers`
 * supaya bertahan setiap kali hosting melakukan redeploy dari GitHub pada
 * filesystem ephemeral. Bila baris tidak ditemukan di database, handler
 * melakukan fallback membaca disk di `dirSampul()` untuk berkas lama.
 */

// Sampul adalah data yang berubah saat aplikasi berjalan; tidak ada versi
// yang boleh disiapkan saat build.
export const dynamic = "force-dynamic";

const TIPE_ISI = "image/webp";

function responsSampul(isi: Buffer, tipe: string): Response {
  return new Response(new Uint8Array(isi), {
    status: 200,
    headers: {
      "content-type": tipe,
      "content-length": String(isi.length),
      // Nama berkas memuat UUID baru setiap kali sampul diganti, jadi satu
      // URL selalu berisi gambar yang sama. Tanpa ini `max-age=0` bawaan
      // Next.js membuat peramban meminta ulang semua sampul setiap kali
      // halaman katalog dibuka.
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ berkas: string }> }
): Promise<Response> {
  const { berkas } = await params;

  // Nama berkas harus berbentuk persis seperti yang ditulis
  // `processAndSaveCover`. Daftar izin ini yang menutup path traversal —
  // nama apa pun yang memuat garis miring, titik-titik, atau backslash tidak
  // pernah sampai ke database maupun `path.join`.
  if (!namaSampulSah(berkas)) {
    return new Response(null, { status: 404 });
  }

  try {
    const dariDb = await readCoverBlob(berkas);
    if (dariDb !== null) {
      return responsSampul(dariDb.data, dariDb.mimeType || TIPE_ISI);
    }
  } catch {
    // Bila database sementara gagal, tetap coba fallback disk sebelum 404.
  }

  let isi: Buffer;
  try {
    isi = await readFile(path.join(dirSampul(), berkas));
  } catch {
    return new Response(null, { status: 404 });
  }

  return responsSampul(isi, TIPE_ISI);
}
