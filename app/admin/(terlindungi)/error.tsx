"use client";

import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";

/**
 * Error Boundary untuk area panel admin terlindungi.
 *
 * Menjadi jaring pengaman terakhir bila permintaan ke server terputus atau
 * ditolak lapisan infrastruktur (mis. payload terlalu besar pada reverse proxy)
 * sehingga admin tidak terjebak di halaman kosong / "This page couldn't load".
 */
export default function AdminError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="admin-page">
      <Link href="/admin/buku" className="admin-back-link">
        <ArrowLeft size={15} aria-hidden="true" /> Kembali ke daftar buku
      </Link>

      <div className="admin-notice admin-notice-error" role="alert">
        <span className="admin-notice-mark" aria-hidden="true">
          !
        </span>
        <div>
          <strong>Terjadi gangguan saat memproses permintaan</strong>
          <p>
            Halaman tidak dapat menyelesaikan aksi barusan. Bila Anda sedang mengunggah sampul,
            pastikan ukurannya tidak melebihi batas 5 MB (JPEG, PNG, atau WebP) dan koneksi stabil,
            lalu coba lagi.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => reset()} className="admin-primary-button">
          <RotateCcw size={15} aria-hidden="true" /> Coba lagi
        </button>
        <Link href="/admin/buku" className="admin-secondary-button">
          Kembali ke daftar buku
        </Link>
      </div>
    </div>
  );
}
