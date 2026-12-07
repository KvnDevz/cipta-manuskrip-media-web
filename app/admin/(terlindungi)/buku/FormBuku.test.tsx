import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FormBuku } from "./FormBuku";
import { STATE_BUKU_AWAL } from "./form-state";
import type { AksiFormBuku, StateFormBuku } from "./form-state";
import AdminError from "../error";

const AKSI_DUMMY: AksiFormBuku = async (sebelumnya) => sebelumnya;

describe("FormBuku", () => {
  it("menampilkan batas ukuran sampul dinamis sesuai prop maxCoverBytes", () => {
    const htmlBawaan = renderToStaticMarkup(
      <FormBuku action={AKSI_DUMMY} awal={STATE_BUKU_AWAL} />
    );
    expect(htmlBawaan).toContain("maksimal 5 MB");

    const htmlKustom = renderToStaticMarkup(
      <FormBuku
        action={AKSI_DUMMY}
        awal={STATE_BUKU_AWAL}
        maxCoverBytes={3 * 1024 * 1024}
      />
    );
    expect(htmlKustom).toContain("maksimal 3 MB");
  });

  it("menampilkan galat sampul dan galat form sambil mempertahankan isian", () => {
    const gagal: StateFormBuku = {
      ...STATE_BUKU_AWAL,
      nilai: { ...STATE_BUKU_AWAL.nilai, title: "Buku Uji Klien" },
      errors: {
        coverPath: "Ukuran sampul (8,0 MB) melebihi batas 5 MB. Pilih berkas yang lebih kecil.",
        form: "Gagal mengirim data buku ke server.",
      },
      percobaan: 1,
      ulangiSampul: true,
    };

    const html = renderToStaticMarkup(<FormBuku action={AKSI_DUMMY} awal={gagal} />);

    expect(html).toContain("Buku Uji Klien");
    expect(html).toContain("Ukuran sampul (8,0 MB) melebihi batas 5 MB");
    expect(html).toContain("Gagal mengirim data buku ke server.");
    expect(html).toContain('aria-invalid="true"');
  });
});

describe("AdminError boundary", () => {
  it("merender layar pemulihan berbahasa Indonesia dengan tombol Coba lagi dan tautan daftar buku", () => {
    const html = renderToStaticMarkup(
      <AdminError error={new Error("Body exceeded 6mb limit.")} reset={() => undefined} />
    );

    expect(html).toContain("Terjadi gangguan");
    expect(html).toContain("Coba lagi");
    expect(html).toContain('href="/admin/buku"');
  });
});
