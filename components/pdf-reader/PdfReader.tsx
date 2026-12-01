"use client";

/**
 * Pembaca PDF halaman penuh (`/baca`) dengan fitur ala Scribd:
 *
 * - gulir lanjut / satu halaman / dua halaman
 * - zoom (sesuaikan lebar, sesuaikan halaman, persen, tombol ±), rotasi
 * - sidebar: thumbnail, daftar isi (outline), pencarian teks
 * - sorotan teks (pilih teks → warna) yang tersimpan di peramban
 * - markah halaman, mode malam, layar penuh, unduh, cetak
 * - pintasan keyboard + posisi baca terakhir yang diingat
 *
 * pdf.js dimuat lewat `import()` dinamis sehingga komponen ini aman dirender
 * oleh server saat build (tanpa `window`), dan worker PDF.js dilayani dari
 * `/pdfjs/` (hasil `npm run pdfjs:sync`).
 */
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type RefObject,
} from "react";
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from "pdfjs-dist";
import {
  AlignJustify,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Info,
  Keyboard,
  LayoutGrid,
  Maximize,
  Minimize,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Printer,
  RotateCw,
  Search,
  Sun,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cariTeks, muatIsi, type Cocok, type EntriIsi, type Kotak } from "./teks";

type Mode = "lanjut" | "tunggal" | "dua";
type Tab = "halaman" | "isi" | "cari";
type ModeSkala = "lebar" | "halaman" | "kustom";
type Sorot = { warna: string; kotak: Kotak[] };
type Palet = { halaman: number; kotak: Kotak[]; x: number; y: number } | null;

const WARNA_SOROT = [
  { nama: "Kuning", nilai: "#ffd54f" },
  { nama: "Hijau", nilai: "#a5d6a7" },
  { nama: "Merah", nilai: "#ef9a9a" },
  { nama: "Biru", nilai: "#90caf9" },
];

const MODE_LABEL: Record<Mode, string> = {
  lanjut: "Gulir lanjut",
  tunggal: "Satu halaman",
  dua: "Dua halaman",
};

const batas = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

/** Ubah kotak ruang PDF menjadi posisi piksel di viewport (mendukung rotasi). */
function kotakKeLayar(
  viewport: PageViewport,
  k: Kotak
): { left: number; top: number; w: number; h: number } {
  const [x0, y0] = viewport.convertToViewportPoint(k.x, k.y);
  const [x1, y1] = viewport.convertToViewportPoint(k.x + k.w, k.y + k.h);
  return {
    left: Math.min(x0, x1),
    top: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

export type PdfReaderProps = {
  /** URL berkas PDF (contoh: /samples/jejak-cahaya.pdf). */
  src: string;
  judul: string;
  penulis?: string;
  /** Nama berkas saat diunduh; bila kosong diambil dari src. */
  berkasNama?: string;
};

export function PdfReader({ src, judul, penulis, berkasNama }: PdfReaderProps) {
  // ------------------------------------------------------------- pemuatan
  const [modul, setModul] = useState<typeof import("pdfjs-dist") | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [hal, setHal] = useState<PDFPageProxy[]>([]);
  const [status, setStatus] = useState<"muat" | "siap" | "gagal">("muat");
  const [ulang, setUlang] = useState(0);
  const [ukuranDasar, setUkuranDasar] = useState<{ w: number; h: number } | null>(null);
  const [meta, setMeta] = useState<{ judul?: string; penulis?: string; pembuat?: string }>({});

  // ------------------------------------------------------------- tampilan
  const [mode, setMode] = useState<Mode>("lanjut");
  const [sisiManual, setSisiManual] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("halaman");
  const [skala, setSkala] = useState(1);
  const [modeSkala, setModeSkala] = useState<ModeSkala>("lebar");
  const [rotasi, setRotasi] = useState(0);
  const [malam, setMalam] = useState(false);
  const [penuh, setPenuh] = useState(false);
  const [sekarang, setSekarang] = useState(1);
  const [menu, setMenu] = useState<"skala" | "tampil" | null>(null);
  const [modal, setModal] = useState<"info" | "pintasan" | null>(null);
  // Toast "lanjut membaca di halaman N" setelah posisi terakhir dipulihkan.
  const [pesan, setPesan] = useState<string | null>(null);
  // Toolbar disembunyikan sementara saat layar penuh agar bacaan immersive.
  const [barSembunyi, setBarSembunyi] = useState(false);

  // ---------------------------------------------------------- pencarian
  const [cariQ, setCariQ] = useState("");
  const [hasil, setHasil] = useState<Cocok[]>([]);
  const [cariAktif, setCariAktif] = useState(-1);
  const [sedangCari, setSedangCari] = useState(false);
  const [isi, setIsi] = useState<EntriIsi[] | null>(null);

  // ------------------------------------------------- sorotan & markah
  const [sorotan, setSorotan] = useState<Record<number, Sorot[]>>({});
  const [markah, setMarkah] = useState<number[]>([]);
  const [palet, setPalet] = useState<Palet>(null);

  // --------------------------------------------------------------- ref
  const akarRef = useRef<HTMLDivElement>(null);
  const gulirRef = useRef<HTMLDivElement>(null);
  const halRefs = useRef(new Map<number, HTMLDivElement>());
  const rafRef = useRef(0);
  const tungguGulir = useRef<{ aktif: boolean; halus: boolean }>({ aktif: false, halus: true });
  const sudahPulih = useRef(false);
  const inputHalRef = useRef<HTMLInputElement>(null);
  const cariInputRef = useRef<HTMLInputElement>(null);
  // Halaman + kotak hasil pencarian yang sedang dibidik supaya bisa
  // digulirkan ke tengah layar, bukan sekadar ke atas kontainer.
  const targetCocok = useRef<{ hal: number; kotak: Kotak } | null>(null);
  // Posisi awal sentuhan jari — untuk gesture usap kiri/kanan pindah halaman.
  const sentuh = useRef<{ x: number; y: number } | null>(null);

  const numPages = doc?.numPages ?? 0;
  const unduhNama = berkasNama ?? src.split("/").pop() ?? "dokumen.pdf";

  // ------------------------------------------------------------ memuat PDF
  useEffect(() => {
    let batal = false;
    let muatTask: ReturnType<typeof import("pdfjs-dist")["getDocument"]> | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (batal) return;
        // Ekstensi `.js`, bukan `.mjs`: CDN hosting (Hostinger hcdn)
        // menyajikan `.mjs` sebagai `text/plain`, dan peramban menolak
        // module worker dengan MIME non-JS — pembaca gagal total ("Dokumen
        // gagal dimuat"). Berkasnya identik; lihat `npm run pdfjs:sync`.
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.js";
        muatTask = pdfjs.getDocument({
          url: src,
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          wasmUrl: "/pdfjs/wasm/",
        });
        const d = await muatTask.promise;
        if (batal) return;
        // Ambil semua proxy halaman lebih dulu: dipakai untuk ukuran placeholder,
        // fit-zoom, dan render sesudah halaman masuk jendela pandang.
        const daftar: PDFPageProxy[] = [];
        for (let i = 1; i <= d.numPages; i += 20) {
          const potongan = await Promise.all(
            Array.from({ length: Math.min(20, d.numPages - i + 1) }, (_, k) => d.getPage(i + k))
          );
          daftar.push(...potongan);
          if (batal) return;
        }
        const p0 = daftar[0].getViewport({ scale: 1 });
        let info: { judul?: string; penulis?: string; pembuat?: string } = {};
        try {
          const m = await d.getMetadata();
          const mentah = m.info as { Title?: unknown; Author?: unknown; Producer?: unknown };
          info = {
            judul: typeof mentah.Title === "string" ? mentah.Title : undefined,
            penulis: typeof mentah.Author === "string" ? mentah.Author : undefined,
            pembuat: typeof mentah.Producer === "string" ? mentah.Producer : undefined,
          };
        } catch {
          /* metadata opsional */
        }
        setModul(pdfjs);
        setDoc(d);
        setHal(daftar);
        setUkuranDasar({ w: p0.width, h: p0.height });
        setMeta(info);
        setStatus("siap");
      } catch {
        if (!batal) setStatus("gagal");
      }
    })();
    return () => {
      batal = true;
      if (muatTask) muatTask.destroy().catch(() => undefined);
    };
  }, [src, ulang]);

  // Lebar layar dibaca lewat useSyncExternalStore: snapshot server tertutup,
  // klien terbuka otomatis di layar lebar — tanpa panglingan hidrasi dan
  // tanpa setState sinkron di dalam efek.
  const layarLebar = useSyncExternalStore(
    (cb) => {
      window.addEventListener("resize", cb);
      return () => window.removeEventListener("resize", cb);
    },
    () => window.innerWidth >= 900,
    () => false
  );
  const sisiBuka = sisiManual ?? layarLebar;

  // ------------------------------------------------------ posisi tersimpan
  useEffect(() => {
    if (status !== "siap") return;
    try {
      const s = localStorage.getItem(`pustaka:sorot:${src}`);
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- pembacaan
          penyimpanan lokal sekali saat dokumen siap; bukan turunan render. */
      if (s) setSorotan(JSON.parse(s) as Record<number, Sorot[]>);
      const m = localStorage.getItem(`pustaka:markah:${src}`);
      if (m) setMarkah(JSON.parse(m) as number[]);
    } catch {
      /* penyimpanan bisa diblokir — abaikan */
    }
  }, [status, src]);

  useEffect(() => {
    if (status !== "siap" || sudahPulih.current) return;
    sudahPulih.current = true;
    try {
      const n = Number(localStorage.getItem(`pustaka:pos:${src}`));
      if (n > 1 && n <= numPages) {
        /* eslint-disable-next-line react-hooks/set-state-in-effect -- pulihkan
            posisi baca terakhir sekali setelah dokumen siap. */
        setSekarang(n);
        tungguGulir.current = { aktif: true, halus: false };
        window.setTimeout(() => setPesan(`Lanjut membaca di halaman ${n}`), 450);
      }
    } catch {
      /* abaikan */
    }
  }, [status, numPages, src]);

  // Toast otomatis hilang setelah beberapa detik.
  useEffect(() => {
    if (!pesan) return;
    const t = window.setTimeout(() => setPesan(null), 3600);
    return () => window.clearTimeout(t);
  }, [pesan]);

  const simpanPos = useCallback(
    (n: number) => {
      try {
        localStorage.setItem(`pustaka:pos:${src}`, String(n));
      } catch {
        /* abaikan */
      }
    },
    [src]
  );

  useEffect(() => {
    if (status !== "siap") return;
    try {
      localStorage.setItem(`pustaka:sorot:${src}`, JSON.stringify(sorotan));
    } catch {
      /* abaikan */
    }
  }, [sorotan, src, status]);

  useEffect(() => {
    if (status !== "siap") return;
    try {
      localStorage.setItem(`pustaka:markah:${src}`, JSON.stringify(markah));
    } catch {
      /* abaikan */
    }
  }, [markah, src, status]);

  // ------------------------------------------------------------- zoom fit
  useEffect(() => {
    if (status !== "siap" || !ukuranDasar) return;
    const el = gulirRef.current;
    if (!el) return;
    // Dijeda150ms agar drag-resize jendela atau buka/tutup panel samping
    // tidak memicu gelombang render ulang seluruh halaman. Skala lama yang
    // selisihnya kurang dari0.5% juga diabaikan — mencegah osilasi saat
    // muncul/hilangnya scrollbar mengubah lebar kontainer.
    let tunda = 0;
    const hitung = (langsung = false) => {
      const jalan = () => {
        const cw = el.clientWidth - 36;
        const ch = el.clientHeight - 40;
        if (cw <= 0) return;
        const putar = rotasi % 180 !== 0;
        const pw = putar ? ukuranDasar.h : ukuranDasar.w;
        const ph = putar ? ukuranDasar.w : ukuranDasar.h;
        let baru = 0;
        if (modeSkala === "lebar") {
          const faktor = mode === "dua" ? 2 : 1;
          const celah = mode === "dua" ? 16 : 0;
          baru = batas((cw - celah) / (pw * faktor), 0.2, 5);
        } else if (modeSkala === "halaman") {
          const lebarTotal = mode === "dua" ? pw * 2 + 16 : pw;
          baru = batas(Math.min(cw / lebarTotal, ch / ph), 0.2, 5);
        } else {
          return;
        }
        setSkala((s) => (Math.abs(s - baru) < 0.005 ? s : baru));
      };
      window.clearTimeout(tunda);
      if (langsung) jalan();
      else tunda = window.setTimeout(jalan, 150);
    };
    hitung(true);
    const ro = new ResizeObserver(() => hitung());
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(tunda);
    };
  }, [status, ukuranDasar, modeSkala, mode, rotasi]);

  // ------------------------------------------------- zoom trackpad / pinch
  // Ctrl/Cmd + scroll roda (termasuk gesture pinch pada trackpad) memperbesar
  // dan memperkecil dokumen di titik kursor, seperti pembaca PDF lain.
  useEffect(() => {
    if (status !== "siap") return;
    const el = gulirRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const faktor = Math.exp(-e.deltaY * 0.0022);
      setModeSkala("kustom");
      setSkala((s) => batas(s * faktor, 0.2, 5));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [status]);

  // ------------------------------------------------------------ halaman aktif
  const daftarTampil = useMemo(() => {
    const semua = Array.from({ length: numPages }, (_, i) => i + 1);
    if (mode === "tunggal") return [sekarang];
    if (mode === "dua") {
      const awal = sekarang % 2 === 1 ? sekarang : sekarang - 1;
      return semua.filter((n) => n === awal || n === awal + 1);
    }
    return semua;
  }, [mode, sekarang, numPages]);

  useEffect(() => {
    const el = gulirRef.current;
    if (!el) return;
    const onScroll = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const batasAtas = el.scrollTop + el.clientHeight * 0.35;
        let akt = daftarTampil[0] ?? 1;
        for (const n of daftarTampil) {
          const node = halRefs.current.get(n);
          if (!node) continue;
          if (node.offsetTop <= batasAtas) akt = n;
          else break;
        }
        setSekarang(akt);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [daftarTampil]);

  useEffect(() => {
    if (status === "siap") simpanPos(sekarang);
  }, [sekarang, simpanPos, status]);

  // Panel thumbnail mengikuti halaman yang sedang dibaca: gulirkan kartu
  // aktif ke tampil tanpa menggulir kontainer utama (bukan leluhurnya).
  useEffect(() => {
    if (status !== "siap" || tab !== "halaman") return;
    const thumb = akarRef.current?.querySelector<HTMLElement>(
      '.pustaka-sisi .pustaka-thumb[aria-current="true"]'
    );
    thumb?.scrollIntoView({ block: "nearest" });
  }, [sekarang, tab, status]);

  // Gulirkan halaman aktif ke tampil (dipanggil lewat tungguGulir).
  useEffect(() => {
    if (!tungguGulir.current.aktif) return;
    tungguGulir.current.aktif = false;
    const node = halRefs.current.get(sekarang);
    if (!node) return;
    const halus = tungguGulir.current.halus;
    const kurangGerak = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const perilaku: ScrollBehavior = halus && !kurangGerak ? "smooth" : "auto";
    const el = gulirRef.current;

    // Bidik hasil pencarian: gulirkan kotaknya ke sekitar sepertiga atas
    // layar supaya konteks kalimatnya ikut terlihat, bukan hanya halamannya.
    const bidik = targetCocok.current;
    if (bidik && bidik.hal === sekarang && el) {
      targetCocok.current = null;
      const page = hal[sekarang - 1];
      if (page) {
        const vp = page.getViewport({ scale: skala, rotation: rotasi });
        const [, y0] = vp.convertToViewportPoint(bidik.kotak.x, bidik.kotak.y);
        const [, y1] = vp.convertToViewportPoint(
          bidik.kotak.x,
          bidik.kotak.y + bidik.kotak.h
        );
        const atas = node.offsetTop + Math.min(y0, y1);
        el.scrollTo({
          top: Math.max(0, atas - el.clientHeight * 0.34),
          behavior: perilaku,
        });
        return;
      }
    }

    node.scrollIntoView({ behavior: perilaku, block: "start" });
  }, [sekarang, mode, daftarTampil, skala, rotasi, hal]);

  const pergiKe = useCallback((n: number, halus = true) => {
    if (!doc) return;
    const target = batas(Math.round(n), 1, doc.numPages);
    setSekarang(target);
    tungguGulir.current = { aktif: true, halus };
  }, [doc]);

  const gantiMode = (m: Mode) => {
    setMode(m);
    setMenu(null);
    tungguGulir.current = { aktif: true, halus: false };
  };

  const zoomKe = (s: number) => {
    setModeSkala("kustom");
    setSkala(batas(s, 0.2, 5));
  };

  const putar = () => setRotasi((r) => (r + 90) % 360);

  // ------------------------------------------------------------ layar penuh
  useEffect(() => {
    const onUbah = () => {
      const p = Boolean(document.fullscreenElement);
      setPenuh(p);
      if (!p) setBarSembunyi(false);
    };
    document.addEventListener("fullscreenchange", onUbah);
    return () => document.removeEventListener("fullscreenchange", onUbah);
  }, []);

  // Selama layar penuh, bar atas dan kaki menghilang setelah kursor diam
  //3 detik agar area baca bersih; gerakkan kursor untuk memunculkannya lagi.
  // Timer direset setiap kali menu/modal terbuka supaya alat tidak lenyap
  // di tengah penggunaan.
  useEffect(() => {
    if (!penuh) return;
    let t = 0;
    const gerak = () => {
      setBarSembunyi(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        if (!menu && !modal && !palet) setBarSembunyi(true);
      }, 3200);
    };
    gerak();
    window.addEventListener("mousemove", gerak, { passive: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousemove", gerak);
    };
  }, [penuh, menu, modal, palet]);
  const togglePenuh = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else akarRef.current?.requestFullscreen().catch(() => undefined);
  };

  // --------------------------------------------------------------- pencarian
  const cocokPerHal = useMemo(() => {
    const peta = new Map<number, { idx: number; kotak: Kotak }[]>();
    hasil.forEach((c, idx) => {
      const arr = peta.get(c.halaman) ?? [];
      arr.push({ idx, kotak: c.kotak });
      peta.set(c.halaman, arr);
    });
    return peta;
  }, [hasil]);

  const jalankanCari = useCallback(
    async (e?: FormEvent) => {
      e?.preventDefault();
      if (!doc) return;
      setSedangCari(true);
      try {
        const h = await cariTeks(doc, cariQ);
        setHasil(h);
        setCariAktif(h.length ? 0 : -1);
        if (h.length) {
          targetCocok.current = { hal: h[0].halaman, kotak: h[0].kotak };
          pergiKe(h[0].halaman);
        }
      } finally {
        setSedangCari(false);
      }
    },
    [doc, cariQ, pergiKe]
  );

  const lompatHasil = (i: number) => {
    const c = hasil[i];
    if (!c) return;
    setCariAktif(i);
    targetCocok.current = { hal: c.halaman, kotak: c.kotak };
    pergiKe(c.halaman);
  };

  const bukaCari = () => {
    setSisiManual(true);
    setTab("cari");
    requestAnimationFrame(() => cariInputRef.current?.focus());
  };

  // ---------------------------------------------------- daftar isi (outline)
  useEffect(() => {
    if (status !== "siap" || !doc || isi !== null) return;
    let batal = false;
    muatIsi(doc)
      .then((d) => {
        if (!batal) setIsi(d.length ? d : []);
      })
      .catch(() => {
        if (!batal) setIsi([]);
      });
    return () => {
      batal = true;
    };
  }, [status, doc, isi]);

  // ------------------------------------------------------- sorotan (anotasi)
  const terimaSeleksi = (halaman: number, kotak: Kotak[], x: number, y: number) => {
    // Palet dijepit ke dalam layar: seleksi di tepi atas/kiri tidak boleh
    // menampilkan palet di luar jangkauan pandang.
    setPalet({
      halaman,
      kotak,
      x: Math.min(Math.max(x, 90), Math.max(90, window.innerWidth - 90)),
      y: Math.max(y, 8),
    });
  };

  const simpanSorot = (warna: string) => {
    if (!palet) return;
    setSorotan((s) => ({
      ...s,
      [palet.halaman]: [...(s[palet.halaman] ?? []), { warna, kotak: palet.kotak }],
    }));
    setPalet(null);
    window.getSelection()?.removeAllRanges();
  };

  const hapusSorot = (halaman: number, idx: number) => {
    setSorotan((s) => {
      const daftar = (s[halaman] ?? []).filter((_, i) => i !== idx);
      return { ...s, [halaman]: daftar };
    });
  };

  useEffect(() => {
    if (!palet) return;
    const tutup = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(".pustaka-palet")) return;
      setPalet(null);
    };
    document.addEventListener("mousedown", tutup);
    return () => document.removeEventListener("mousedown", tutup);
  }, [palet]);

  // ---------------------------------------------------------------- markah
  const markahAktif = markah.includes(sekarang);
  const toggleMarkah = useCallback(() => {
    setMarkah((m) =>
      m.includes(sekarang) ? m.filter((x) => x !== sekarang) : [...m, sekarang].sort((a, b) => a - b)
    );
  }, [sekarang]);

  // ----------------------------------------------------------------- cetak
  const cetak = () => {
    try {
      const bingkai = document.createElement("iframe");
      bingkai.setAttribute("aria-hidden", "true");
      bingkai.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      bingkai.src = src;
      document.body.appendChild(bingkai);
      bingkai.onload = () => {
        bingkai.contentWindow?.focus();
        bingkai.contentWindow?.print();
        window.setTimeout(() => bingkai.remove(), 60_000);
      };
    } catch {
      /* pencetakan bisa diblokir peramban — abaikan */
    }
  };

  // ------------------------------------------------------------ pintasan
  useEffect(() => {
    if (status !== "siap") return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const mengetik = Boolean(
        t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
      );
      if (e.key === "Escape") {
        setMenu(null);
        setModal(null);
        setPalet(null);
        if (mengetik) (t as HTMLInputElement).blur();
        return;
      }
      if (mengetik) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const lonjak = mode === "dua" ? 2 : 1;

      if (ctrl && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        bukaCari();
        return;
      }
      if (ctrl && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        toggleMarkah();
        return;
      }
      if (ctrl) return;

      switch (e.key) {
        case "ArrowRight":
        case "PageDown":
          if (mode !== "lanjut") {
            e.preventDefault();
            pergiKe(sekarang + lonjak);
          }
          break;
        case "ArrowLeft":
        case "PageUp":
          if (mode !== "lanjut") {
            e.preventDefault();
            pergiKe(sekarang - lonjak);
          }
          break;
        case " ":
          if (mode !== "lanjut") {
            e.preventDefault();
            pergiKe(sekarang + lonjak);
          }
          break;
        case "ArrowDown":
          if (mode !== "lanjut") {
            e.preventDefault();
            pergiKe(sekarang + 1);
          }
          break;
        case "ArrowUp":
          if (mode !== "lanjut") {
            e.preventDefault();
            pergiKe(sekarang - 1);
          }
          break;
        case "Home":
          e.preventDefault();
          pergiKe(1);
          break;
        case "End":
          e.preventDefault();
          pergiKe(numPages);
          break;
        case "+":
        case "=":
          e.preventDefault();
          zoomKe(skala * 1.15);
          break;
        case "-":
        case "_":
          e.preventDefault();
          zoomKe(skala / 1.15);
          break;
        case "0":
          e.preventDefault();
          setModeSkala("halaman");
          break;
        case "1":
          e.preventDefault();
          zoomKe(1);
          break;
        case "r":
        case "R":
          putar();
          break;
        case "f":
        case "F":
          togglePenuh();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, mode, sekarang, skala, numPages, pergiKe, toggleMarkah]);

  // Daftar isi datar untuk menandai entri aktif.
  const rataIsi = useMemo(() => {
    const flat: EntriIsi[] = [];
    const jalan = (d: EntriIsi[]) => {
      for (const e of d) {
        flat.push(e);
        if (e.anak.length) jalan(e.anak);
      }
    };
    jalan(isi ?? []);
    return flat;
  }, [isi]);

  // Entri daftar isi yang sedang aktif: entri terakhir (paling dalam) yang
  // halamannya tidak melebihi posisi baca sekarang — perilaku standar
  // daftar isi, bukan sorotan hanya pada halaman yang persis sama.
  const entriAktif = useMemo(() => {
    let pilihan: EntriIsi | null = null;
    for (const e of rataIsi) {
      if (e.halaman !== null && e.halaman <= sekarang) pilihan = e;
    }
    return pilihan;
  }, [rataIsi, sekarang]);

  // ------------------------------------------------------------- render UI
  if (status === "gagal") {
    return (
      <div className="pustaka" data-testid="pustaka" ref={akarRef}>
        <div className="pustaka-gagal" role="alert">
          <strong>Dokumen gagal dimuat</strong>
          <p>
            Berkas PDF tidak dapat dibuka. Periksa koneksi lalu coba lagi — halaman lain di situs
            ini tetap berfungsi normal.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatus("muat");
              setUlang((u) => u + 1);
            }}
          >
            Muat ulang dokumen
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`pustaka${malam ? " malam" : ""}${barSembunyi ? " sembunyi-bar" : ""}`}
      data-testid="pustaka"
      ref={akarRef}
    >
      {/* ------------------------------------------------------------ toolbar */}
      <div className="pustaka-bar" role="toolbar" aria-label="Alat pembaca PDF">
        <Link href="/" className="pustaka-kembali">
          <ArrowLeft aria-hidden="true" size={16} />
          <span>Kembali</span>
        </Link>

        <div className="pustaka-judul">
          <strong>{meta.judul || judul}</strong>
          <small>{meta.penulis || penulis || "Pratinjau dokumen"}</small>
        </div>

        <div className="pustaka-bar-tengah">
          <button
            type="button"
            className={`pustaka-tbn${sisiBuka ? " aktif" : ""}`}
            aria-pressed={sisiBuka}
            aria-label={sisiBuka ? "Tutup panel samping" : "Buka panel samping"}
            title="Panel samping (thumbnail, daftar isi, cari)"
            onClick={() => setSisiManual(!sisiBuka)}
          >
            {sisiBuka ? <PanelLeftClose size={17} /> : <PanelLeft size={17} />}
          </button>

          <span className="pustaka-pemisah" aria-hidden="true" />

          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Halaman sebelumnya"
            title="Halaman sebelumnya (←)"
            disabled={sekarang <= 1}
            onClick={() => pergiKe(sekarang - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span className="pustaka-nomor">
            <input
              ref={inputHalRef}
              type="number"
              min={1}
              max={numPages || 1}
              value={sekarang}
              aria-label="Nomor halaman"
              onChange={(e) => {
                // Biarkan kolom kosong saat pengguna sedang mengetik ulang.
                if (e.target.value === "") return;
                const n = Number(e.target.value);
                if (Number.isFinite(n)) pergiKe(n, false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  pergiKe(Number((e.target as HTMLInputElement).value));
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <span aria-hidden="true">/</span>
            <span>{numPages || "—"}</span>
          </span>
          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Halaman berikutnya"
            title="Halaman berikutnya (→)"
            disabled={sekarang >= numPages}
            onClick={() => pergiKe(sekarang + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="pustaka-bar-kanan">
          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Cari teks"
            title="Cari dalam dokumen (Ctrl+F)"
            onClick={bukaCari}
          >
            <Search size={17} />
          </button>

          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Perkecil"
            title="Perkecil (−)"
            onClick={() => zoomKe(skala / 1.15)}
          >
            <ZoomOut size={17} />
          </button>
          <button
            type="button"
            className="pustaka-tbn lebar"
            aria-haspopup="menu"
            aria-expanded={menu === "skala"}
            title="Pilihan zoom"
            onClick={() => setMenu(menu === "skala" ? null : "skala")}
          >
            {modeSkala === "kustom" ? `${Math.round(skala * 100)}%` : modeSkala === "lebar" ? "Lebar" : "Halaman"}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Perbesar"
            title="Perbesar (+)"
            onClick={() => zoomKe(skala * 1.15)}
          >
            <ZoomIn size={17} />
          </button>

          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Putar halaman"
            title="Putar 90° (R)"
            onClick={putar}
          >
            <RotateCw size={17} />
          </button>

          <button
            type="button"
            className="pustaka-tbn"
            aria-haspopup="menu"
            aria-expanded={menu === "tampil"}
            aria-label="Mode tampilan"
            title="Mode tampilan"
            onClick={() => setMenu(menu === "tampil" ? null : "tampil")}
          >
            {mode === "lanjut" ? <AlignJustify size={17} /> : mode === "tunggal" ? <FileText size={17} /> : <LayoutGrid size={17} />}
          </button>

          <span className="pustaka-pemisah" aria-hidden="true" />

          <button
            type="button"
            className={`pustaka-tbn${malam ? " aktif" : ""}`}
            aria-pressed={malam}
            aria-label="Mode malam"
            title="Mode malam"
            onClick={() => setMalam((m) => !m)}
          >
            {malam ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            type="button"
            className={`pustaka-tbn${markahAktif ? " aktif" : ""}`}
            aria-pressed={markahAktif}
            aria-label="Tandai halaman ini"
            title="Tandai halaman (Ctrl+B)"
            onClick={toggleMarkah}
          >
            {markahAktif ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>
          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Informasi dokumen"
            title="Informasi dokumen"
            onClick={() => setModal("info")}
          >
            <Info size={17} />
          </button>
          <button
            type="button"
            className="pustaka-tbn"
            aria-label="Pintasan papan ketik"
            title="Pintasan papan ketik"
            onClick={() => setModal("pintasan")}
          >
            <Keyboard size={17} />
          </button>
          <a className="pustaka-tbn" href={src} download={unduhNama} aria-label="Unduh PDF" title="Unduh berkas">
            <Download size={17} />
          </a>
          <button type="button" className="pustaka-tbn" aria-label="Cetak" title="Cetak" onClick={cetak}>
            <Printer size={17} />
          </button>
          <button
            type="button"
            className="pustaka-tbn"
            aria-label={penuh ? "Keluar dari layar penuh" : "Layar penuh"}
            title="Layar penuh (F)"
            onClick={togglePenuh}
          >
            {penuh ? <Minimize size={17} /> : <Maximize size={17} />}
          </button>
        </div>

        {menu && (
          <>
            <div className="pustaka-tirai" onClick={() => setMenu(null)} aria-hidden="true" />
            <div className="pustaka-menu" role="menu">
              {menu === "skala" ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    aria-current={modeSkala === "lebar"}
                    onClick={() => {
                      setModeSkala("lebar");
                      setMenu(null);
                    }}
                  >
                    Sesuaikan lebar
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    aria-current={modeSkala === "halaman"}
                    onClick={() => {
                      setModeSkala("halaman");
                      setMenu(null);
                    }}
                  >
                    Sesuaikan halaman
                  </button>
                  <hr />
                  <button
                    type="button"
                    role="menuitem"
                    aria-current={modeSkala === "kustom" && Math.abs(skala - 1) < 0.01}
                    onClick={() => {
                      zoomKe(1);
                      setMenu(null);
                    }}
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      zoomKe(2);
                      setMenu(null);
                    }}
                  >
                    200%
                  </button>
                </>
              ) : (
                <>
                  {(["lanjut", "tunggal", "dua"] as Mode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="menuitem"
                      aria-current={mode === m}
                      onClick={() => gantiMode(m)}
                    >
                      {MODE_LABEL[m]}
                    </button>
                  ))}
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className="pustaka-progres" aria-hidden="true">
        <i style={{ width: `${numPages ? (sekarang / numPages) * 100 : 0}%` }} />
      </div>

      {/* --------------------------------------------------------------- isi */}
      <div className="pustaka-isi">
        {sisiBuka && (
          <>
            <div
              className="pustaka-tirai pustaka-tirai-sisi"
              aria-hidden="true"
              onClick={() => setSisiManual(false)}
            />
            <aside className="pustaka-sisi terbuka" aria-label="Panel pembaca">
              <div className="pustaka-sisi-tab" role="tablist" aria-label="Panel samping">
                {(
                  [
                    ["halaman", "Halaman"],
                    ["isi", "Daftar Isi"],
                    ["cari", "Cari"],
                  ] as [Tab, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pustaka-sisi-isi">
                {tab === "halaman" && (
                  <div className="pustaka-thumb-grid" role="list">
                    {hal.map((page, i) => (
                      <Thumbnail
                        key={page.pageNumber}
                        page={page}
                        nomor={i + 1}
                        aktif={sekarang === i + 1}
                        ditandai={markah.includes(i + 1)}
                        gulirRef={gulirRef}
                        pilih={() => {
                          pergiKe(i + 1);
                          if (window.innerWidth < 900) setSisiManual(false);
                        }}
                      />
                    ))}
                  </div>
                )}

                {tab === "isi" &&
                  (isi === null || isi.length === 0 ? (
                    <p className="pustaka-kosong">
                      {isi === null ? "Membaca daftar isi…" : "Dokumen ini tidak memiliki daftar isi (outline)."}
                    </p>
                  ) : (
                    <nav aria-label="Daftar isi dokumen">
                      {isi.map((e, i) => (
                        <IsiNode
                          key={`${e.judul}-${i}`}
                          entri={e}
                          dalam={false}
                          aktifEntri={entriAktif}
                          pergiKe={pergiKe}
                        />
                      ))}
                    </nav>
                  ))}

                {tab === "cari" && (
                  <>
                    <form className="pustaka-cari-form" onSubmit={jalankanCari} role="search">
                      <input
                        ref={cariInputRef}
                        type="search"
                        value={cariQ}
                        placeholder="Cari kata dalam dokumen…"
                        aria-label="Cari kata dalam dokumen"
                        onChange={(e) => setCariQ(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" || !hasil.length || sedangCari) return;
                          // Hasil sudah ada: Enter menyusuri hasil berikutnya
                          // (Shift+Enter sebelumnya) alih-alih mencari ulang.
                          e.preventDefault();
                          const arah = e.shiftKey ? -1 : 1;
                          const awal = cariAktif < 0 ? (arah > 0 ? 0 : hasil.length - 1) : cariAktif;
                          lompatHasil((awal + arah + hasil.length) % hasil.length);
                        }}
                      />
                      <button type="submit" disabled={sedangCari}>
                        {sedangCari ? "…" : "Cari"}
                      </button>
                    </form>

                    {hasil.length > 0 && (
                      <div className="pustaka-cari-status">
                        <span>
                          {cariAktif >= 0 ? cariAktif + 1 : 0} dari {hasil.length} hasil
                        </span>
                        <span className="pustaka-cari-nav">
                          <button
                            type="button"
                            aria-label="Hasil sebelumnya"
                            disabled={cariAktif <= 0}
                            onClick={() => lompatHasil(cariAktif - 1)}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label="Hasil berikutnya"
                            disabled={cariAktif >= hasil.length - 1}
                            onClick={() => lompatHasil(cariAktif + 1)}
                          >
                            <ChevronRight size={14} />
                          </button>
                        </span>
                      </div>
                    )}

                    {cariQ && !hasil.length && !sedangCari && (
                      <p className="pustaka-kosong">Tidak ada hasil untuk “{cariQ}”.</p>
                    )}

                    <div role="list">
                      {hasil.map((c, i) => (
                        <button
                          key={`${i}-${c.halaman}`}
                          type="button"
                          role="listitem"
                          className={`pustaka-hasil${i === cariAktif ? " aktif" : ""}`}
                          onClick={() => lompatHasil(i)}
                        >
                          <strong>Halaman {c.halaman}</strong>
                          <span>{c.cuplikan}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </aside>
          </>
        )}

        {status !== "siap" ? (
          <div className="pustaka-muat" role="status">
            <span className="pustaka-muat-rangka" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>Memuat dokumen…</span>
          </div>
        ) : (
          <div
            className="pustaka-gulir"
            ref={gulirRef}
            tabIndex={0}
            aria-label="Halaman dokumen"
            onTouchStart={(e) => {
              if (e.touches.length > 1) {
                sentuh.current = null;
                return;
              }
              const t = e.touches[0];
              sentuh.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const s = sentuh.current;
              sentuh.current = null;
              if (!s) return;
              const t = e.changedTouches[0];
              const dx = t.clientX - s.x;
              const dy = t.clientY - s.y;
              // Utamakan usapan horizontal yang jelas; abaikan geseran
              // menyerong atau hampir vertikal (biarkan gulir alami).
              if (Math.abs(dx) < 64 || Math.abs(dy) > 56) return;
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed) return;
              const lonjak = mode === "dua" ? 2 : 1;
              pergiKe(sekarang + (dx < 0 ? lonjak : -lonjak));
            }}
          >
            <div className="pustaka-berkas">
              {(mode === "dua" ? [daftarTampil] : daftarTampil.map((n) => [n])).map((grup) => (
                <div
                  key={`grup-${grup.join("-")}`}
                  className={`pustaka-grup${mode === "dua" ? " dua" : ""}`}
                >
                  {grup.map((n) => {
                    const page = hal[n - 1];
                    if (!page) return null;
                    return (
                      <HalamanView
                        key={`${n}-${mode}`}
                        page={page}
                        nomor={n}
                        skala={skala}
                        rotasi={rotasi}
                        modul={modul}
                        gulirRef={gulirRef}
                        cocok={cocokPerHal.get(n) ?? []}
                        cocokAktif={cariAktif}
                        sorotan={sorotan[n] ?? []}
                        daftarkan={(el) => {
                          if (el) halRefs.current.set(n, el);
                          else halRefs.current.delete(n);
                        }}
                        onSeleksi={terimaSeleksi}
                        onHapusSorot={hapusSorot}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* --------------------------------------------------------------- kaki */}
      <div className="pustaka-kaki">
        <span>
          Halaman <strong>{sekarang}</strong> dari {numPages}
          {markah.length > 0 && <> · {markah.length} markah</>}
        </span>
        <span className="pustaka-pintasan-hint">
          <kbd>←</kbd> <kbd>→</kbd> pindah halaman · <kbd>Ctrl</kbd>+<kbd>F</kbd> cari ·{" "}
          <kbd>Ctrl</kbd>+<kbd>B</kbd> tandai · <kbd>F</kbd> layar penuh
        </span>
        <span>{Math.round(skala * 100)}%</span>
      </div>

      {/* --------------------------------------------------------------- toast */}
      {pesan && (
        <div className="pustaka-toast" role="status">
          {pesan}
        </div>
      )}

      {/* --------------------------------------------------------------- palet */}
      {palet && (
        <div
          className="pustaka-palet"
          role="toolbar"
          aria-label="Sorot teks terpilih"
          style={{ left: palet.x, top: palet.y }}
        >
          {WARNA_SOROT.map((w) => (
            <button
              key={w.nilai}
              type="button"
              className="warna"
              style={{ background: w.nilai }}
              title={`Sorot ${w.nama.toLowerCase()}`}
              aria-label={`Sorot ${w.nama.toLowerCase()}`}
              onClick={() => simpanSorot(w.nilai)}
            />
          ))}
        </div>
      )}

      {/* -------------------------------------------------------------- modal */}
      {modal && (
        <div
          className="pustaka-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pustaka-modal-judul"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div className="pustaka-modal-kartu">
            {modal === "info" ? (
              <>
                <h2 id="pustaka-modal-judul">Informasi dokumen</h2>
                <dl>
                  <dt>Judul</dt>
                  <dd>{meta.judul || judul}</dd>
                  <dt>Penulis</dt>
                  <dd>{meta.penulis || penulis || "—"}</dd>
                  <dt>Jumlah halaman</dt>
                  <dd>{numPages}</dd>
                  <dt>Pembuat</dt>
                  <dd>{meta.pembuat || "—"}</dd>
                  <dt>Berkas</dt>
                  <dd>{unduhNama}</dd>
                  <dt>Sumber</dt>
                  <dd>{src}</dd>
                </dl>
              </>
            ) : (
              <>
                <h2 id="pustaka-modal-judul">Pintasan papan ketik</h2>
                <div className="pustaka-pintasan">
                  <kbd>←</kbd>
                  <span>Halaman sebelumnya (mode paged)</span>
                  <kbd>→</kbd>
                  <span>Halaman berikutnya (mode paged)</span>
                  <kbd>Spasi</kbd>
                  <span>Maju satu halaman</span>
                  <kbd>Home / End</kbd>
                  <span>Halaman pertama / terakhir</span>
                  <kbd>+ / −</kbd>
                  <span>Perbesar / perkecil</span>
                  <kbd>0</kbd>
                  <span>Sesuaikan halaman</span>
                  <kbd>1</kbd>
                  <span>Zoom 100%</span>
                  <kbd>R</kbd>
                  <span>Putar halaman</span>
                  <kbd>F</kbd>
                  <span>Layar penuh</span>
                  <kbd>Ctrl+F</kbd>
                  <span>Cari teks</span>
                  <kbd>Ctrl+B</kbd>
                  <span>Tandai halaman</span>
                  <kbd>Esc</kbd>
                  <span>Tutup panel</span>
                </div>
              </>
            )}
            <button type="button" className="pustaka-modal-tutup" onClick={() => setModal(null)}>
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ================================================================ halaman */

type HalProps = {
  page: PDFPageProxy;
  nomor: number;
  skala: number;
  rotasi: number;
  modul: typeof import("pdfjs-dist") | null;
  gulirRef: RefObject<HTMLDivElement | null>;
  cocok: { idx: number; kotak: Kotak }[];
  cocokAktif: number;
  sorotan: Sorot[];
  daftarkan: (el: HTMLDivElement | null) => void;
  onSeleksi: (halaman: number, kotak: Kotak[], x: number, y: number) => void;
  onHapusSorot: (halaman: number, idx: number) => void;
};

function HalamanView({
  page,
  nomor,
  skala,
  rotasi,
  modul,
  gulirRef,
  cocok,
  cocokAktif,
  sorotan,
  daftarkan,
  onSeleksi,
  onHapusSorot,
}: HalProps) {
  const wadah = useRef<HTMLDivElement>(null);
  const kanvas = useRef<HTMLCanvasElement>(null);
  const lapisTeks = useRef<HTMLDivElement>(null);
  // Kunci viewport bitmap yang sedang tampil — mencegah render ulang yang
  // tidak perlu saat halaman kembali terlihat dengan skala yang sama.
  const vpTerakhir = useRef("");
  const [terlihat, setTerlihat] = useState(() => nomor <= 2);

  const viewport = useMemo(
    () => page.getViewport({ scale: skala, rotation: rotasi }),
    [page, skala, rotasi]
  );

  // Pantau kehadiran halaman di jendela pandang (render digantungkan).
  useEffect(() => {
    const el = wadah.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => setTerlihat(entries.some((e) => e.isIntersecting)),
      { root: gulirRef.current ?? null, rootMargin: "700px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [gulirRef]);

  // Render kanvas — dobel-buffer: bitmap baru digambar di kanvas sementara
  // lalu disalin ke layar dalam satu putaran JavaScript, sehingga zoom atau
  // rotasi tidak pernah menyisakan kedip putih. Wadah yang belum punya kelas
  // `tampil` menampilkan placeholder bergerak lewat CSS; begitu salinan
  // siap, kanvas dimudar-masukkan dengan transisi halus.
  useEffect(() => {
    if (!terlihat) return;
    const c = kanvas.current;
    if (!c) return;
    const wadahEl = wadah.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const lebar = Math.max(1, Math.round(viewport.width * dpr));
    const tinggi = Math.max(1, Math.round(viewport.height * dpr));
    const kunci = `${lebar}x${tinggi}x${rotasi}`;
    // Bitmap lama masih sah untuk viewport yang sama (mis. kembali dari
    // gulir jauh) — langsung tampilkan tanpa render ulang.
    if (vpTerakhir.current === kunci && wadahEl?.classList.contains("tampil")) return;
    wadahEl?.classList.remove("tampil");

    let batal = false;
    let tugas: ReturnType<typeof page.render> | null = null;
    (async () => {
      try {
        const sementara = document.createElement("canvas");
        sementara.width = lebar;
        sementara.height = tinggi;
        tugas = page.render({
          canvas: sementara,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        await tugas.promise;
        if (batal) return;
        c.width = lebar;
        c.height = tinggi;
        c.style.width = `${Math.round(viewport.width)}px`;
        c.style.height = `${Math.round(viewport.height)}px`;
        c.getContext("2d")?.drawImage(sementara, 0, 0);
        vpTerakhir.current = kunci;
        wadahEl?.classList.add("tampil");
      } catch {
        if (batal) return; // dibatalkan zoom/rotasi — biarkan run berikutnya
        // Kegagalan nyata: tampilkan keadaan kosong tanpa loop percobaan.
        c.style.width = `${Math.round(viewport.width)}px`;
        c.style.height = `${Math.round(viewport.height)}px`;
        vpTerakhir.current = kunci;
        wadahEl?.classList.add("tampil");
      }
    })();
    return () => {
      batal = true;
      try {
        tugas?.cancel();
      } catch {
        /* sudah selesai */
      }
    };
  }, [terlihat, page, viewport, rotasi]);

  // Lapisan teks: pemilihan, salin, dan dasar pencarian visual.
  useEffect(() => {
    if (!terlihat || !modul) return;
    const kont = lapisTeks.current;
    if (!kont) return;
    let batal = false;
    kont.innerHTML = "";
    (async () => {
      try {
        const isi = await page.getTextContent();
        if (batal) return;
        const lapis = new modul.TextLayer({
          textContentSource: isi,
          container: kont,
          viewport,
        });
        await lapis.render();
      } catch {
        /* lapisan teks bersifat pelengkap */
      }
    })();
    return () => {
      batal = true;
      kont.innerHTML = "";
    };
  }, [terlihat, modul, page, viewport]);

  const saatLepas = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const rentang = sel.getRangeAt(0);
    const el = wadah.current;
    if (!el || !el.contains(rentang.commonAncestorContainer)) return;
    const base = el.getBoundingClientRect();
    const kotak: Kotak[] = [];
    for (const r of Array.from(rentang.getClientRects())) {
      if (r.width < 1 || r.height < 1) continue;
      const [x0, y0] = viewport.convertToPdfPoint(r.left - base.left, r.top - base.top);
      const [x1, y1] = viewport.convertToPdfPoint(r.right - base.left, r.bottom - base.top);
      kotak.push({
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0),
      });
    }
    if (!kotak.length) return;
    const r = rentang.getBoundingClientRect();
    onSeleksi(nomor, kotak, r.left + r.width / 2, r.top - 10);
  };

  const gaya = {
    width: `${Math.round(viewport.width)}px`,
    height: `${Math.round(viewport.height)}px`,
    "--scale-factor": String(viewport.scale),
    "--user-unit": String(viewport.userUnit ?? 1),
  } as CSSProperties;

  return (
    <div
      ref={(el) => {
        wadah.current = el;
        daftarkan(el);
      }}
      className="pustaka-halaman"
      style={gaya}
      data-halaman={nomor}
      onMouseUp={saatLepas}
    >
      <canvas ref={kanvas} aria-label={`Halaman ${nomor}`} role="img" />

      {/* sorotan hasil pencarian */}
      {cocok.length > 0 && (
        <div className="pustaka-halaman-kuningan" aria-hidden="true">
          {cocok.map(({ idx, kotak }) => {
            const r = kotakKeLayar(viewport, kotak);
            return (
              <i
                key={idx}
                className={idx === cocokAktif ? "aktif" : ""}
                style={{
                  left: `${r.left}px`,
                  top: `${r.top}px`,
                  width: `${r.w}px`,
                  height: `${r.h}px`,
                }}
              />
            );
          })}
        </div>
      )}

      <div ref={lapisTeks} className="pustaka-teks" />

      {/* sorotan pengguna */}
      {sorotan.length > 0 && (
        <div className="pustaka-sorotan">
          {sorotan.map((s, i) =>
            s.kotak.map((k, j) => {
              const r = kotakKeLayar(viewport, k);
              return (
                <button
                  key={`${i}-${j}`}
                  type="button"
                  style={{
                    left: `${r.left}px`,
                    top: `${r.top}px`,
                    width: `${r.w}px`,
                    height: `${r.h}px`,
                    background: s.warna,
                  }}
                  title="Klik untuk menghapus sorotan"
                  aria-label="Hapus sorotan ini"
                  onClick={() => onHapusSorot(nomor, i)}
                />
              );
            })
          )}
        </div>
      )}

      <span className="pustaka-halaman-no">{nomor}</span>
    </div>
  );
}

/* ============================================================== thumbnail */

type ThumbProps = {
  page: PDFPageProxy;
  nomor: number;
  aktif: boolean;
  ditandai: boolean;
  gulirRef: RefObject<HTMLDivElement | null>;
  pilih: () => void;
};

function Thumbnail({ page, nomor, aktif, ditandai, gulirRef, pilih }: ThumbProps) {
  const tombol = useRef<HTMLButtonElement>(null);
  const kanvas = useRef<HTMLCanvasElement>(null);
  const [terlihat, setTerlihat] = useState(nomor <= 16);

  useEffect(() => {
    const el = tombol.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => setTerlihat(entries.some((e) => e.isIntersecting)),
      { rootMargin: "300px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [gulirRef]);

  useEffect(() => {
    if (!terlihat) return;
    const c = kanvas.current;
    if (!c) return;
    const base = page.getViewport({ scale: 1 });
    const lebar = 116;
    const viewport = page.getViewport({ scale: lebar / base.width });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(viewport.width * dpr);
    c.height = Math.round(viewport.height * dpr);
    c.style.width = `${Math.round(viewport.width)}px`;
    c.style.height = `${Math.round(viewport.height)}px`;
    let batal = false;
    let tugas: ReturnType<typeof page.render> | null = null;
    (async () => {
      try {
        tugas = page.render({ canvas: c, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        await tugas.promise;
      } catch {
        /* abaikan */
      }
      if (batal && tugas) {
        try {
          tugas.cancel();
        } catch {
          /* sudah selesai */
        }
      }
    })();
    return () => {
      batal = true;
      try {
        tugas?.cancel();
      } catch {
        /* sudah selesai */
      }
    };
  }, [terlihat, page]);

  return (
    <button
      ref={tombol}
      type="button"
      role="listitem"
      className="pustaka-thumb"
      aria-current={aktif}
      aria-label={`Halaman ${nomor}${ditandai ? ", ditandai" : ""}`}
      onClick={pilih}
    >
      <canvas ref={kanvas} />
      {ditandai && (
        <BookmarkCheck className="pustaka-thumb-bintang" size={14} aria-hidden="true" fill="currentColor" />
      )}
      <span className="pustaka-thumb-no">{nomor}</span>
    </button>
  );
}

/* ============================================================== daftar isi */

function IsiNode({
  entri,
  dalam,
  aktifEntri,
  pergiKe,
}: {
  entri: EntriIsi;
  dalam: boolean;
  aktifEntri: EntriIsi | null;
  pergiKe: (n: number) => void;
}) {
  const aktif = entri === aktifEntri;
  return (
    <div>
      <button
        type="button"
        className={`pustaka-isi-item${aktif ? " aktif" : ""}`}
        style={dalam ? { paddingLeft: 22, fontSize: 12 } : undefined}
        disabled={entri.halaman === null}
        onClick={() => entri.halaman && pergiKe(entri.halaman)}
      >
        <span>{entri.judul}</span>
        {entri.halaman !== null && <span className="no">{entri.halaman}</span>}
      </button>
      {entri.anak.map((anak, i) => (
        <IsiNode
          key={`${anak.judul}-${i}`}
          entri={anak}
          dalam
          aktifEntri={aktifEntri}
          pergiKe={pergiKe}
        />
      ))}
    </div>
  );
}
