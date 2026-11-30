import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Page from "./page";

/**
 * Halaman `/baca` — pratinjau pembaca PDF.
 *
 * Dirender di server tanpa database: yang dijaga agar tetap benar adalah
 * kerangka alat baca (toolbar, judul, tautan sumber berkas) ikut terkirim
 * dalam HTML statis, sehingga halaman tetap berbentuk walau JavaScript
 * belum berjalan.
 */
describe("halaman pembaca /baca", () => {
  const html = renderToStaticMarkup(<Page />);

  it("membungkus dokumen dengan kerangka pembaca", () => {
    expect(html).toContain('data-testid="pustaka"');
    expect(html).toContain('aria-label="Alat pembaca PDF"');
    expect(html).toContain("Memuat dokumen");
  });

  it("menampilkan judul, penulis, dan sumber dummy PDF", () => {
    expect(html).toContain("Jejak Cahaya di Balik Kabut");
    expect(html).toContain("Ayu Larasati");
    expect(html).toContain("/samples/jejak-cahaya.pdf");
  });

  it("menyediakan aksi utama: cari, zoom, unduh, cetak, layar penuh", () => {
    expect(html).toContain('aria-label="Cari teks"');
    expect(html).toContain('aria-label="Perbesar"');
    expect(html).toContain('aria-label="Unduh PDF"');
    expect(html).toContain('aria-label="Cetak"');
    expect(html).toContain('aria-label="Layar penuh"');
  });
});
