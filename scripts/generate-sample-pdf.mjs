/**
 * Membuat dummy PDF "real" untuk pratinjau pembaca PDF di `/baca`.
 *
 * Hasilnya: `public/samples/jejak-cahaya.pdf` — sebuah novel contoh ±20
 * halaman A5 dengan sampul berwarna, halaman hak cipta, kata pengantar,
 * daftar isi (nomor halaman sungguhan lewat dua pass), enam bab, penulis,
 * footer nomor halaman, serta **outline/bookmark PDF** yang dibaca panel
 * "Daftar Isi" di pembaca.
 *
 * Font DejaVu di-embed agar berkas mandiri (tak bergantung font sistem
 * pembaca). Jalankan dengan:
 *
 *     npm run pdf:contoh
 */
import PDFDocument from "pdfkit";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const akar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const keluar = path.join(akar, "public", "samples", "jejak-cahaya.pdf");
mkdirSync(path.dirname(keluar), { recursive: true });

const FONT_DIR = "/usr/share/fonts/truetype/dejavu";
const FONT = {
  serif: path.join(FONT_DIR, "DejaVuSerif.ttf"),
  serifBold: path.join(FONT_DIR, "DejaVuSerif-Bold.ttf"),
  sans: path.join(FONT_DIR, "DejaVuSans.ttf"),
  sansBold: path.join(FONT_DIR, "DejaVuSans-Bold.ttf"),
};
const pakaiFontSistem = Object.values(FONT).every((f) => existsSync(f));

// ---------------------------------------------------------------------------
// Isi buku — karangan fiktif, khusus untuk pratinjau.
// ---------------------------------------------------------------------------

const JUDUL = "Jejak Cahaya di Balik Kabut";
const PENULIS = "Ayu Larasati";
const PENERBIT = "CV Cipta Manuskrip Media";

const BAB = [
  {
    judul: "Pagi di Kaliurang",
    paragraf: [
      "Kabut masih menggantung rendah ketika Laras membuka pintu rumah tua itu. Udara pegunungan menyusup lewat celah jendela yang tidak tertutup rapat, membawa aroma tanah basah dan daun pinus yang baru saja disiram hujan semalam. Sudah dua belas tahun ia tidak menginjakkan kaki di Kaliurang, dan kabutnya, katanya dalam hati, tidak pernah berubah — tetap tipis, tetap sabar, menunggu matahari naik sebelum menyingkir perlahan.",
      "Rumah peninggalan ibunya berdiri persis seperti dalam ingatan: pagar besi yang catnya mengelupas, teras panjang dengan enam tiang, dan pohon jambu biji di halaman belakang yang kini tinggal tunggul. Ayahnya sudah lama pindah ke rumah anak bungsu di Semarang; kunci rumah diserahkan kepada Laras lewat sepucuk surat yang singkat, tanpa penjelasan, tanpa pesan terakhir yang berarti.",
      "Di dalam, perabotan tertutup kain putih seperti mayat-mayat kecil yang menunggu dibangunkan. Laras menarik kain itu satu per satu: meja makan, kursi goyang ibu, rak buku di sudut ruang tamu. Debu beterbangan, menari di batang cahaya yang masuk lewat tirai. Ia menemukan kotak kardus di bawah meja rumahtangga — kotak yang sama yang dulu ia larang ibunya buang, isinya surat-surat yang tidak pernah dikirim.",
      "Ia duduk di lantai teras, membiarkan kopi dingin di tangan. Dari sini, garis Merapi terlihat samar di balik selimut awan. Kembali ke sini bukan berarti pulang, pikirnya; pulang adalah tempat yang tidak lagi menuntut penjelasan. Dan mungkin itulah alasan ia menyetir sembilan jam dari Jakarta semalam — untuk berhenti menuntut, setidaknya selama kabut ini belum menyingkir.",
      "Seorang tetangga menyapanya dari balik pagar ketika matahari baru sepenggal naik. “Dik Laras? Sudah lama tidak kelihatan.” Laras tersenyum, menjawab dengan sapaan yang hampir lupa bentuknya. Ada rasa aneh menyapa orang-orang yang mengingat versi dirinya yang lebih muda — versi yang belum sempat kehilangan apa pun.",
    ],
  },
  {
    judul: "Surat yang Tak Terkirim",
    paragraf: [
      "Kotak kardus itu berisi tiga puluh tujuh surat. Laras menghitungnya dua kali di bawah lampu teras, kertas-kertas yang menguning, dilipat rapi, sebagian besar tanpa perangko. Tanggalnya berjajar dari Maret 1998 sampai Desember 2004 — rentang waktu yang persis sama dengan tahun-tahun ibunya menolak pergi dari rumah ini.",
      "Surat-surat itu ditujukan kepada seseorang bernama Prasetyo. Laras tidak mengenal nama itu. Ayahnya bernama Sutrisno; tetangga di seberang jalan bernama Pak Darmo; tidak ada Prasetyo dalam daftar nama yang boleh makan di meja makan mereka. Ia membaca dua surat pertama dengan hati berdebar, lalu berhenti, seolah membaca curahan hati ibunya di depan umum adalah satu bentuk pengkhianatan.",
      "“Kalau kamu menemukan ini, tulis ibu, berarti aku sudah tidak sempat menjelaskannya sendiri.” Kalimat itu terulang di awal setiap surat, selalu dengan titik koma yang gagah, seolah ibunya tahu suatu hari anaknya akan membongkar kotak ini sendirian. Laras menutupnya, membukanya lagi, membacanya sampai kabut berganti senja.",
      "Prasetyo adalah guru mengarang di Yogyakarta tempat ibunya belajar menulis sebelum menikah. Mereka bertemu di kelas cerita pendek malam hari, di sebuah ruang atas toko buku yang sudah lama bubar. Surat-surat itu tidak pernah dikirim karena, seperti tertulis di halaman terakhir, ibunya merasa “sudah terlambat untuk hal-hal yang tidak pernah dimulai”.",
      "Laras memotret setiap halaman dengan ponselnya, lalu melipat kertas-kertas itu kembali persis seperti semula. Ia tidak memutuskan apa pun malam itu. Beberapa temuan, pikirnya, harus diberi waktu duduk sebentar sebelum ditanya balik kepada dunia.",
    ],
  },
  {
    judul: "Kabut Setelah Hujan",
    paragraf: [
      "Hujan datang menjelang sore, deras sebentar lalu berubah jadi gerimis yang tidak punya niat berhenti. Laras berdiri di teras, menonton air membelah genteng seng yang berkarat. Rumah ini punya suara sendiri ketika hujan: tetes yang jatuh ke ember, langkah kucing tetangga di pagar, desis kompor listrik di dapur yang tidak pernah ia lupakan.",
      "Di antara surat-surat ibunya, ada satu fotokopi cerita pendek berjudul “Kabut Setelah Hujan”. Tokohnya perempuan yang kembali ke kampung halaman untuk mengubur sesuatu yang bukan jasad. Laras membacanya tiga kali. Gaya bahasanya gugup di beberapa tempat, kuat di tempat lain, tapi ending-nya persis seperti hidup yang sedang ia jalani: perempuan itu tidak menemukan jawaban, ia menemukan alasan untuk tinggal sebentar lagi.",
      "Malamnya, lampu di ruang tamu berkedip. Laras menyalakan lilin yang ia temukan di laci dapur, lalu duduk di lantai bersama tumpukan surat, fotokopi cerita, dan buku tamu pernikahan orang tuanya yang isinya hampir seluruhnya tanda tangan tamu yang sudah tiada. Ia menyadari, dengan tiba-tiba, bahwa kembali bukanlah soal menemukan rumah — tapi soal menemukan versi dirinya yang mau mendengar.",
      "Sekarang kabut turun lagi, menutupi jalan setapak menuju sumber air. Laras tidak menyalakan senter. Ia berjalan pelan, sebagaimana ibunya dulu mengajarkannya: di kabut, yang penting bukan melihat jauh, melihatlah satu langkah ke depan, lalu langkah berikutnya.",
    ],
  },
  {
    judul: "Pertemuan di Toko Buku Lama",
    paragraf: [
      "Toko buku di Jalan Kaliurang itu masih ada, meski papan namanya tinggal huruf “B” yang nyaris luruh. Pemiliknya, Pak Hartono, kini duduk di kursi roda di belakang kasir, membaca koran dengan kacamata tebal. Ia mengenali Laras sebelum Laras sempat menyapa. “Anaknya Bu Ratna, ya? Kamu mirip, tapi kamu lebih tinggi.”",
      "Di rak pojok, Laras menemukan map berisi kumpulan cerita hasil kelas menulis malam tahun 1999. Di situ ada nama Prasetyo sebagai penyunting, dan ada nama Ratna Kusuma sebagai penulis cerita pembuka — ibunya. Pak Hartono menyerahkan map itu tanpa diminta. “Sudah dua puluhan tahun orang mencari ini dan tidak ada yang datang. Kalau kamu anaknya, ambil saja.”",
      "Mereka berbincang sampai toko tutup, tentang kelas menulis yang dulu memadukan guru, petani, dan pegawai kantor dalam satu ruang sempit; tentang generasi yang menulis surat sebelum ada yang namanya pesan instan; tentang kota yang berubah sementara orang-orangnya pura-pura tidak berubah. Hartono berkata, “Menulis adalah cara paling sopan untuk tidak melupakan.”“",
      "Laras pulang membawa map itu di pelukan, melewati jalan yang lampunya padam satu per satu. Kabut belum turun, tapi udara sudah dingin. Di kepalanya, ibunya sedang duduk di kelas malam itu, menulis kalimat pertama yang entah berapa kali ia hapus dan tulis ulang — persis seperti Laras selama sepuluh tahun terakhir di depan naskah-naskahnya yang tidak pernah selesai.",
    ],
  },
  {
    judul: "Angin dari Timur",
    paragraf: [
      "Maret membawa angin kering. Kabut menghilang, digantikan debu tipis yang membuat mata pedas. Laras memutuskan merapikan rumah seluruhnya: kain putih dicuci, jendela dibuka, rak buku dikosongkan lalu diisi ulang berdasarkan urutan tahun. Di balik tumpukan buku agama ayahnya, ia menemukan map biru berisi naskah ibunya yang belum pernah terbit.",
      "Naskah itu berjudul “Jejak Cahaya di Balik Kabut” — judul yang kini, entah kebetulan atau tidak, melekat pada hari-hari Laras di Kaliurang. Tiga ratus halaman, dicetak rapi, dengan koreksi pensil di hampir setiap paragraf. Bab terakhir berhenti di tengah kalimat, seolah penulisnya berdiri tiba-tiba dan berjalan keluar ruangan untuk mengambil sesuatu yang tidak pernah kembali.",
      "Laras membaca naskah itu di beranda, dari pagi sampai lampu jalan menyala. Ibu menulis tentang perempuan-perempuan yang tinggal, bukan pergi; tentang cinta yang tidak sempat menjadi nama; tentang kota kecil yang menyimpan angin dari timur setiap kali seseorang harus mengucapkan selamat tinggal. Bab terakhir yang terhenti itu justru yang paling jujur, pikirnya — beberapa cerita memang tidak butuh akhir, hanya butuh pembaca.",
      "Malam itu Laras menyalakan komputer lamanya yang masih berfungsi. Ia memindai halaman per halaman, memperbaiki huruf yang terpotong, lalu menyimpannya sebagai berkas PDF. Untuk pertama kalinya sejak pulang, ia mengetik satu kalimat sendiri sebagai pembuka: “Ada cahaya yang tidak meminta dilihat — ia hanya menunggu kabut selesai berjalan.”",
      "Angin dari timur bertiup lewat jendela terbuka. Di halaman layar, kalimat itu berkedip pelan, menunggu keputusan: diteruskan, atau dibiarkan seperti ibunya — jujur pada keheningan. Laras menekan tombol simpan, lalu membiarkan jendela tetap terbuka semalaman.",
    ],
  },
  {
    judul: "Cahaya yang Kembali",
    paragraf: [
      "Pengumuman pameran naskah muncul di papan komunitas toko buku: satu halaman, dicetak hitam putih, menutup pendaftaran dua minggu lagi. Pak Hartono yang menempelnya, dan Pak Hartono pula yang menelepon Laras keesokan harinya. “Kamu sudah membaca naskah ibumu, kan? Pameran itu untuk naskah yang belum sempat selesai.”",
      "Laras menolak dua kali, menunda tiga kali, lalu mendaftar pada hari terakhir dengan tangan yang gemetar. Ia membawa bab terakhir yang ia tulis sendiri — bukan menyelesaikan naskah ibunya, melainkan berdiri di sampingnya, seperti dua orang yang duduk berdampingan di kelas menulis malam itu. Ia menamai bagian barunya “Cahaya yang Kembali”.",
      "Malam sebelum pameran, kabut turun lagi. Laras berdiri di teras yang sama, memegang salinan cetak naskah setebal empat ratus halaman. Ia ingat kalimat ibunya di surat terakhir: “Aku tidak menunggu jawaban, Nak. Aku hanya menunggu kamu cukup tenang untuk mendengar.” Mungkin, pikir Laras, pulang adalah cara paling panjang untuk mendengar itu.",
      "Di ruang pameran, orang-orang berjalan lamban di antara meja-meja naskah. Seorang mahasiswa berhenti di meja Laras, membaca pembuka itu dua kali, lalu bertanya, “Ini lanjutan dari cerita siapa?” Laras menjawab, “Dari ibu saya. Dan dari saya.” Mahasiswa itu mengangguk seolah mengerti sesuatu yang lebih besar dari dua nama di sampul.",
      "Ketika lampu ruangan dimatikan dan hanya lampu meja yang menyala, Laras menutup naskah terakhir. Di halaman penutupnya, untuk pertama kalinya, ia menulis satu kalimat tanpa ragu: “Cahaya tidak pernah hilang; ia hanya menunggu kita berhenti berlari.” Di luar, kabut mulai turun — dan kali ini, Laras tidak menyalakan senter.",
    ],
  },
];

const TENTANG_PENULIS = [
  "Ayu Larasati lahir di Yogyakarta dan besar di antara dua kota: kota tempat ia belajar menulis, dan kota tempat ia akhirnya kembali menulis. Karya-karyanya berputar di sekitar rumah, ingatan keluarga, dan orang-orang yang memilih tinggal ketika dunia menawarkan keberangkatan.",
  "Jejak Cahaya di Balik Kabut adalah novel keduanya. Sebelumnya ia menulis kumpulan cerita pendek yang menjadi finalis sayembara naskah tingkat nasional. Ia tinggal di Kaliurang bersama dua kucing, satu meja kayu, dan kotak-kotak surat yang tidak pernah ia buang.",
  "Berkas ini adalah contoh fiktif untuk pratinjau fitur pembaca PDF pada situs CV Cipta Manuskrip Media — bukan publikasi resmi.",
];

const KATA_PENGANTAR = [
  "Novel ini lahir dari kebiasaan menulis surat yang tidak pernah dikirim — kebiasaan yang, saya yakin, masih dijalani banyak orang di tengah segala kesempatan untuk menyampaikan sesuatu dengan segera. Ada kalimat yang hanya layak disimpan, bukan dikirim; ada perasaan yang tumbuh justru karena dibiarkan diam.",
  "Saya menulisnya selama tiga tahun, berhenti dan mulai lagi empat kali, sebagian besar di meja sebuah kafe yang sudah tutup dan di teras rumah tua yang kini tinggal kenangan. Setiap kali berhenti, kabut datang; setiap kali melanjutkan, kabut pula yang menunjukkan satu langkah ke depan.",
  "Terima kasih untuk para pembaca yang sabar menunggu, untuk keluarga yang mengizinkan keheningan, dan untuk kota kecil di kaki gunung yang mengajarkan bahwa kembali bukan kekalahan. Semoga kisah ini menemukan Anda di waktu yang tepat — entah di pagi yang berkabut, atau di malam yang sudah jernih.",
];

// ---------------------------------------------------------------------------
// Utilitas
// ---------------------------------------------------------------------------

const W = 419.53; // lebar A5
const H = 595.28; // tinggi A5
const M = { top: 58, bottom: 58, left: 54, right: 54 };
const TEKS = W - M.left - M.right;

const WARNA = {
  teal: "#0f3d46",
  tealTua: "#0b2c33",
  emas: "#c9a45c",
  teks: "#23302f",
  redup: "#7d8a86",
  krem: "#f7f3e9",
};

/** Bangun seluruh dokumen. `toc` = peta nomor halaman untuk daftar isi. */
function bangun(toc) {
  const doc = new PDFDocument({
    size: "A5",
    margins: M,
    bufferPages: true,
    info: {
      Title: JUDUL,
      Author: PENULIS,
      Subject: "Novel contoh — pratinjau pembaca PDF",
      Keywords: "pratinjau, penerbitan, Cipta Manuskrip Media, novel",
      Creator: PENERBIT,
      Producer: "pdfkit",
    },
  });

  if (pakaiFontSistem) {
    doc.registerFont("Serif", FONT.serif);
    doc.registerFont("SerifBold", FONT.serifBold);
    doc.registerFont("Sans", FONT.sans);
    doc.registerFont("SansBold", FONT.sansBold);
  } else {
    doc.registerFont("Serif", "Helvetica");
    doc.registerFont("SerifBold", "Helvetica-Bold");
    doc.registerFont("Sans", "Helvetica");
    doc.registerFont("SansBold", "Helvetica-Bold");
  }

  /** Nomor halaman (1-based) halaman yang sedang ditulis. */
  const halamanIni = () => doc.bufferedPageRange().count;
  const halaman = {}; // catatan awal halaman untuk TOC & outline

  // --- 1. Sampul -----------------------------------------------------------
  doc.rect(0, 0, W, H).fill(WARNA.tealTua);
  // Senja: lingkaran emas + siluet gunung + pita kabut.
  doc.save();
  doc.fillOpacity(0.9).circle(W / 2, 205, 64).fill(WARNA.emas);
  doc.fillOpacity(1);
  doc
    .moveTo(0, 330)
    .bezierCurveTo(90, 268, 150, 318, 232, 286)
    .bezierCurveTo(310, 256, 360, 300, W, 262)
    .lineTo(W, H)
    .lineTo(0, H)
    .closePath()
    .fill("#12333a");
  doc
    .moveTo(0, 392)
    .bezierCurveTo(120, 352, 250, 410, W, 366)
    .lineTo(W, H)
    .lineTo(0, H)
    .closePath()
    .fill("#0d292f");
  doc.fillOpacity(0.16).rect(0, 300, W, 44).fill("#ffffff");
  doc.fillOpacity(0.1).rect(0, 356, W, 30).fill("#ffffff");
  doc.restore();
  // Bingkai emas.
  doc.lineWidth(1).strokeOpacity(0.85).strokeColor(WARNA.emas).rect(26, 26, W - 52, H - 52).stroke();
  doc.strokeOpacity(1);
  // Wordmark penerbit.
  doc.font("SansBold").fontSize(8).fillColor(WARNA.emas)
    .text("CIPTA MANUSKRIP MEDIA", 0, 64, { width: W, align: "center", characterSpacing: 3, lineBreak: false });
  doc.font("Sans").fontSize(7).fillColor("#9fb6b2")
    .text("EDISI DIGITAL — PRATINJAU", 0, 78, { width: W, align: "center", characterSpacing: 2, lineBreak: false });
  // Judul.
  doc.font("SerifBold").fontSize(25).fillColor("#f6f1e4")
    .text(JUDUL, 46, 150, { width: W - 92, align: "center", lineGap: 4 });
  doc.font("Serif").fontSize(11).fillColor("#d9c79b")
    .text("sebuah novel", 0, 258, { width: W, align: "center", lineBreak: false });
  // Penulis.
  doc.font("SansBold").fontSize(10).fillColor("#f6f1e4")
    .text(PENULIS.toUpperCase(), 0, H - 150, { width: W, align: "center", characterSpacing: 2.5, lineBreak: false });
  doc.font("Sans").fontSize(7.5).fillColor("#9fb6b2")
    .text("Diterbitkan oleh " + PENERBIT, 0, H - 130, { width: W, align: "center", lineBreak: false });

  // --- 2. Hak cipta --------------------------------------------------------
  doc.addPage();
  doc.font("Serif").fontSize(8.5).fillColor(WARNA.teks)
    .text(JUDUL, M.left, H - 170, { width: TEKS, align: "left", lineGap: 3 });
  doc.font("Sans").fontSize(7.5).fillColor(WARNA.redup)
    .text(
      [
        "Karya fiktif — contoh pratinjau fitur pembaca PDF.",
        "© 2026 " + PENULIS + ". Hak cipta dilindungi undang-undang.",
        "Penerbit: " + PENERBIT + ", Yogyakarta.",
        "ISBN 978-602-1234-56-7 (contoh, tidak terdaftar).",
        "Edisi digital ini dibuat khusus untuk menguji seluruh fitur",
        "pembaca: daftar isi, pencarian teks, sorotan, dan markah halaman.",
      ].join("\n"),
      { width: TEKS, align: "left", lineGap: 4 }
    );

  // --- 3. Kata pengantar ---------------------------------------------------
  doc.addPage();
  halaman.kataPengantar = halamanIni();
  doc.font("SansBold").fontSize(9).fillColor(WARNA.emas)
    .text("KATA PENGANTAR", M.left, M.top, { lineBreak: false });
  doc.moveDown(1.3);
  doc.font("Serif").fontSize(9.8).fillColor(WARNA.teks);
  for (const p of KATA_PENGANTAR) {
    doc.text(p, { align: "justify", lineGap: 3.7, paragraphGap: 5 });
  }
  doc.moveDown(0.7);
  doc.font("Serif").fontSize(9.5).fillColor(WARNA.redup)
    .text("— " + PENULIS + ", Kaliurang", { align: "right", lineBreak: false });

  // --- 4. Daftar isi -------------------------------------------------------
  doc.addPage();
  halaman.daftarIsi = halamanIni();
  doc.font("SansBold").fontSize(9).fillColor(WARNA.emas)
    .text("DAFTAR ISI", M.left, M.top, { lineBreak: false });
  doc.moveDown(1.8);

  const entri = [
    { label: "Kata Pengantar", page: halaman.kataPengantar },
    ...BAB.map((b, i) => ({ label: "Bab " + (i + 1) + " — " + b.judul, page: toc ? toc.bab[i] : null, bab: true })),
    { label: "Tentang Penulis", page: toc ? toc.tentang : null },
  ];
  let y = M.top + 44;
  for (const e of entri) {
    doc.font(e.bab ? "SerifBold" : "Serif").fontSize(9.5).fillColor(WARNA.teks);
    const lebarLabel = doc.widthOfString(e.label);
    doc.text(e.label, M.left, y, { width: TEKS - 46, lineBreak: false });
    doc.font("Sans").fontSize(9).fillColor(WARNA.redup)
      .text(e.page ? String(e.page) : "—", M.left + TEKS - 42, y, { width: 42, align: "right", lineBreak: false });
    // Titik-titik penghubung.
    doc.save();
    doc.lineWidth(0.6).strokeColor("#c9d4d1").dash(1.5, { space: 3 })
      .moveTo(M.left + lebarLabel + 8, y + 6.5)
      .lineTo(M.left + TEKS - 48, y + 6.5)
      .stroke();
    doc.undash();
    doc.restore();
    y += e.bab ? 24 : 20;
  }
  doc.font("Sans").fontSize(7.5).fillColor(WARNA.redup)
    .text(
      "Berkas contoh untuk situs " + PENERBIT + ". Gunakan panel Daftar Isi di pembaca untuk melompat antarbab.",
      M.left,
      H - 118,
      { width: TEKS, align: "left", lineGap: 3 }
    );

  // --- 5. Bab --------------------------------------------------------------
  BAB.forEach((b, i) => {
    doc.addPage();
    halaman.bab = halaman.bab || [];
    halaman.bab[i] = halamanIni();
    doc.font("Sans").fontSize(8).fillColor(WARNA.emas)
      .text("BAB " + (i + 1), M.left, M.top + 6, { lineBreak: false });
    doc.font("SerifBold").fontSize(17).fillColor(WARNA.teks)
      .text(b.judul, M.left, M.top + 24, { width: TEKS, lineGap: 2 });
    // Garis emas di bawah judul.
    doc.lineWidth(1.4).strokeColor(WARNA.emas)
      .moveTo(M.left, M.top + 58).lineTo(M.left + 56, M.top + 58).stroke();
    doc.moveDown(3.4);
    doc.font("Serif").fontSize(10).fillColor(WARNA.teks);
    for (const p of b.paragraf) {
      doc.text(p, { align: "justify", lineGap: 4.6, paragraphGap: 7 });
    }
  });

  // --- 6. Tentang penulis --------------------------------------------------
  doc.addPage();
  halaman.tentang = halamanIni();
  doc.font("SansBold").fontSize(9).fillColor(WARNA.emas)
    .text("TENTANG PENULIS", M.left, M.top, { lineBreak: false });
  doc.moveDown(1.6);
  // Foto profil palsu (bingkai + inisial), agar halaman terasa nyata.
  doc.save();
  doc.roundedRect(M.left, M.top + 40, 84, 104, 6).fill("#e7eef0");
  doc.font("SerifBold").fontSize(34).fillColor(WARNA.teal)
    .text("AL", M.left, M.top + 74, { width: 84, align: "center", lineBreak: false });
  doc.restore();
  doc.font("Serif").fontSize(10).fillColor(WARNA.teks);
  let yPenulis = M.top + 40;
  doc.text(TENTANG_PENULIS[0], M.left + 100, yPenulis, {
    width: TEKS - 100,
    align: "justify",
    lineGap: 4.6,
    paragraphGap: 7,
  });
  doc.text(TENTANG_PENULIS[1], M.left, M.top + 164, { width: TEKS, align: "justify", lineGap: 4.6, paragraphGap: 7 });
  doc.text(TENTANG_PENULIS[2], M.left, H - 150, { width: TEKS, align: "justify", lineGap: 4.6 });
  doc.font("Sans").fontSize(7.5).fillColor(WARNA.redup)
    .text("— selesai —", 0, H - 96, { width: W, align: "center", lineBreak: false });

  // --- Footer nomor halaman (di luar margin bawah) -------------------------
  const rentang = doc.bufferedPageRange();
  for (let i = rentang.start; i < rentang.start + rentang.count; i++) {
    doc.switchToPage(i);
    if (i === 0) continue; // sampul tanpa nomor
    const page = doc.page;
    const bawahLama = page.margins.bottom;
    page.margins.bottom = 0;
    doc.font("Sans").fontSize(8).fillColor("#8a938f")
      .text(String(i + 1), 0, page.height - 40, { width: page.width, align: "center", lineBreak: false });
    page.margins.bottom = bawahLama;
  }

  // --- Outline/bookmark PDF (0-based index halaman) ------------------------
  if (toc) {
    doc.outline.addItem("Sampul", { pageNumber: 0 });
    doc.outline.addItem("Kata Pengantar", { pageNumber: halaman.kataPengantar - 1 });
    doc.outline.addItem("Daftar Isi", { pageNumber: halaman.daftarIsi - 1 });
    const babRoot = doc.outline.addItem("Isi Buku", { expanded: true });
    BAB.forEach((b, i) => {
      babRoot.addItem("Bab " + (i + 1) + " — " + b.judul, { pageNumber: halaman.bab[i] - 1 });
    });
    doc.outline.addItem("Tentang Penulis", { pageNumber: halaman.tentang - 1 });
  }

  return { doc, halaman };
}

// ---------------------------------------------------------------------------
// Dua pass: pass 1 mengukur nomor halaman, pass 2 menulis TOC + outline.
// ---------------------------------------------------------------------------

function render(doc, tujuan) {
  return new Promise((resolve, reject) => {
    const stream = createWriteStream(tujuan);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.on("error", reject);
    doc.pipe(stream);
    doc.end();
  });
}

const pass1 = bangun(null);
const toc = { bab: pass1.halaman.bab, tentang: pass1.halaman.tentang };
await render(pass1.doc, path.join(path.dirname(keluar), ".pass1.tmp.pdf"));

const pass2 = bangun(toc);
await render(pass2.doc, keluar);

// Hapus berkas sementara pass 1.
const { rm } = await import("node:fs/promises");
await rm(path.join(path.dirname(keluar), ".pass1.tmp.pdf"), { force: true });

console.log(`Dummy PDF jadi: ${path.relative(akar, keluar)} (${pass2.halaman.bab.length} bab)`);
