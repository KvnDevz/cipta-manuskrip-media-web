/**
 * Jembatan MySQL untuk lingkungan tanpa server MySQL native.
 *
 * Mendengarkan koneksi di DB_PORT (default 3306), berbicara protokol klien
 * MySQL (protocol::HandshakeV41, mysql_native_password), dan mengeksekusi
 * setiap pernyataan lewat mesin MySQL 9.7 yang dikompilasi ke WebAssembly
 * (mysql-wasm). Dengan ini `mysql2`, `npm run db:migrate`, dan aplikasi jalan
 * tanpa perubahan kode apa pun — cukup arahkan DB_HOST/DB_PORT ke bridge ini.
 *
 * Cakupan: COM_QUERY (termasuk skrip multi-pernyataan), COM_INIT_DB,
 * COM_CHANGE_USER, COM_PING, COM_QUIT, COM_SET_OPTION, COM_RESET_CONNECTION.
 * Protokol biner (prepared statement) tidak digunakan oleh aplikasi ini —
 * mysql2 hanya memakai `query()` yang memakai protokol teks.
 *
 * Jalankan: node scripts/mysql-bridge.mjs
 */
import net from "node:net";
import { MySQL } from "mysql-wasm";
import { charsetKolomWire } from "./mysql-bridge-charset.mjs";

const PORT = Number(process.env.DB_PORT || 3306);
const HOST = process.env.DB_BRIDGE_HOST || "127.0.0.1";
const VERSI_SERVER = "9.7.4-mysql-wasm-bridge";

// Capability yang diiklankan ke klien.
const CAPS =
  0x00000001 | // CLIENT_LONG_PASSWORD
  0x00000004 | // CLIENT_LONG_FLAG
  0x00000008 | // CLIENT_CONNECT_WITH_DB
  0x00000200 | // CLIENT_PROTOCOL_41
  0x00002000 | // CLIENT_TRANSACTIONS
  0x00008000 | // CLIENT_SECURE_CONNECTION
  0x00010000 | // CLIENT_MULTI_STATEMENTS
  0x00020000 | // CLIENT_MULTI_RESULTS
  0x00040000 | // CLIENT_PS_MULTI_RESULTS
  0x00080000 | // CLIENT_PLUGIN_AUTH
  0x00200000; //  CLIENT_PLUGIN_AUTH_LENENC_CLIENT_DATA

const SERVER_STATUS_AUTOCOMMIT = 0x0002;
const SERVER_MORE_RESULTS = 0x0008;

/** SQLSTATE umum dari errno — mysql2 membentuk `.code` dari errno. */
function sqlStateDari(errno) {
  const peta = {
    1044: "28000",
    1045: "28000",
    1046: "42000",
    1048: "23000",
    1049: "42000",
    1050: "42S01",
    1051: "42S02",
    1054: "42S22",
    1062: "23000",
    1064: "42000",
    1103: "42000",
    1146: "42S02",
    1216: "23000",
    1217: "23000",
    1364: "23000",
    1451: "23000",
    1452: "23000",
  };
  return peta[errno] || "HY000";
}

// ---------------------------------------------------------------------------
// Penulis/pembaca paket
// ---------------------------------------------------------------------------

function tulisUint16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n & 0xffff, 0);
  return b;
}

function tulisUint32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

function tulisLenenc(n) {
  const v = BigInt(n);
  if (v < 0xfbn) return Buffer.from([Number(v)]);
  if (v < 0x10000n) {
    const b = Buffer.alloc(3);
    b[0] = 0xfc;
    b.writeUInt16LE(Number(v), 1);
    return b;
  }
  if (v < 0x1000000n) {
    const b = Buffer.alloc(4);
    b[0] = 0xfd;
    b.writeUIntLE(Number(v), 1, 3);
    return b;
  }
  const b = Buffer.alloc(9);
  b[0] = 0xfe;
  b.writeBigUInt64LE(v, 1);
  return b;
}

function tulisLenencBytes(isi) {
  return Buffer.concat([tulisLenenc(isi.length), isi]);
}

function tulisLenencString(teks) {
  return tulisLenencBytes(Buffer.from(String(teks), "utf8"));
}

function tulisNullString(teks) {
  return Buffer.concat([Buffer.from(String(teks), "utf8"), Buffer.from([0])]);
}

function paket(seq, payload) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(payload.length, 0, 3);
  header[3] = seq & 0xff;
  return Buffer.concat([header, payload]);
}

function paketOk(seq, { affected = 0, insertId = 0, status = SERVER_STATUS_AUTOCOMMIT } = {}) {
  return paket(
    seq,
    Buffer.concat([
      Buffer.from([0x00]),
      tulisLenenc(affected),
      tulisLenenc(insertId),
      tulisUint16(status),
      tulisUint16(0),
    ]),
  );
}

function paketEof(seq, status = SERVER_STATUS_AUTOCOMMIT) {
  return paket(seq, Buffer.concat([Buffer.from([0xfe]), tulisUint16(0), tulisUint16(status)]));
}

function paketErr(seq, errno, pesan, state) {
  return paket(
    seq,
    Buffer.concat([
      Buffer.from([0xff]),
      tulisUint16(errno),
      Buffer.from(`#${state || sqlStateDari(errno)}`, "ascii"),
      Buffer.from(String(pesan), "utf8"),
    ]),
  );
}

class Pembaca {
  constructor(buffer) {
    this.b = buffer;
    this.i = 0;
  }
  uint8() {
    return this.b[this.i++];
  }
  uint16() {
    const v = this.b.readUInt16LE(this.i);
    this.i += 2;
    return v;
  }
  uint32() {
    const v = this.b.readUInt32LE(this.i);
    this.i += 4;
    return v;
  }
  lenenc() {
    const first = this.b[this.i++];
    if (first < 0xfb) return first;
    if (first === 0xfb) return null;
    if (first === 0xfc) return this.uint16();
    if (first === 0xfd) {
      const v = this.b.readUIntLE(this.i, 3);
      this.i += 3;
      return v;
    }
    const v = this.b.readBigUInt64LE(this.i);
    this.i += 8;
    return Number(v);
  }
  bytes(n) {
    const v = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return v;
  }
  nullString() {
    const akhir = this.b.indexOf(0, this.i);
    if (akhir < 0) {
      const s = this.b.subarray(this.i);
      this.i = this.b.length;
      return s.toString("utf8");
    }
    const s = this.b.subarray(this.i, akhir);
    this.i = akhir + 1;
    return s.toString("utf8");
  }
}

// ---------------------------------------------------------------------------
// Mesin eksekusi (diantrikan — mysql-wasm tidak reentrAN)
// ---------------------------------------------------------------------------

const db = await MySQL.create();
let antrean = Promise.resolve();
function jalankan(fungsi) {
  const hasil = antrean.then(fungsi, fungsi);
  antrean = hasil.then(
    () => undefined,
    () => undefined,
  );
  return hasil;
}

function kolomKeWire(f, skema) {
  // Susunan packet::ColumnDefinition41.
  const tipe = typeof f.type === "number" ? f.type : 254;
  // Teks memakai kolasi utf8mb4, tetapi kolom BLOB/MEDIUMBLOB (charset 63)
  // wajib tetap binary agar mysql2 mengembalikan Buffer mentah tanpa merusak
  // byte biner (mis. gambar WebP di book_covers).
  const charset = charsetKolomWire(tipe, f.charset);
  return Buffer.concat([
    tulisLenencString("def"),
    tulisLenencString(skema || ""),
    tulisLenencString(f.table || ""),
    tulisLenencString(f.orgTable || f.table || ""),
    tulisLenencString(f.name),
    tulisLenencString(f.orgName || f.name),
    Buffer.from([0x0c]),
    tulisUint16(charset),
    tulisUint32(f.length || 0),
    Buffer.from([tipe & 0xff]),
    tulisUint16(f.flags || 0),
    Buffer.from([f.decimals || 0, 0, 0]),
  ]);
}

function nilaiKeBuffer(nilai) {
  if (nilai === null || nilai === undefined) return Buffer.from([0xfb]);
  if (nilai instanceof Uint8Array) return tulisLenencBytes(Buffer.from(nilai));
  if (typeof nilai === "bigint") return tulisLenencString(nilai.toString());
  if (typeof nilai === "boolean") return tulisLenencString(nilai ? "1" : "0");
  if (nilai instanceof Date) {
    const p = (n) => String(n).padStart(2, "0");
    const ymd = `${nilai.getFullYear()}-${p(nilai.getMonth() + 1)}-${p(nilai.getDate())}`;
    const hms = `${p(nilai.getHours())}:${p(nilai.getMinutes())}:${p(nilai.getSeconds())}`;
    return tulisLenencString(`${ymd} ${hms}`);
  }
  if (typeof nilai === "object") return tulisLenencString(JSON.stringify(nilai));
  return tulisLenencString(String(nilai));
}

// ---------------------------------------------------------------------------
// Koneksi
// ---------------------------------------------------------------------------

let idKoneksi = 1;

function acak(n) {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = 1 + Math.floor(Math.random() * 255);
  return b;
}

function handshakePayload(id) {
  return Buffer.concat([
    Buffer.from([0x0a]),
    tulisNullString(VERSI_SERVER),
    tulisUint32(id),
    acak(8),
    Buffer.from([0x00]),
    tulisUint16(CAPS & 0xffff),
    Buffer.from([45]), // utf8mb4_general_ci
    tulisUint16(SERVER_STATUS_AUTOCOMMIT),
    tulisUint16((CAPS >>> 16) & 0xffff),
    Buffer.from([21]), // panjang auth data (20 + NUL)
    Buffer.alloc(10),
    acak(12),
    Buffer.from([0x00]),
    tulisNullString("mysql_native_password"),
  ]);
}

net
  .createServer((socket) => {
    const id = idKoneksi++;
    socket.setNoDelay(true);
    let buffer = Buffer.alloc(0);
    let selesaiHandshake = false;
    let skema = ""; // database aktif pada koneksi ini

    socket.on("error", () => socket.destroy());

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      prosesBuffer().catch((err) => {
        if (!socket.destroyed) {
          socket.write(paketErr(1, err.errno || 1064, err.message));
          socket.destroy();
        }
      });
    });

    async function prosesBuffer() {
      while (buffer.length >= 4) {
        const len = buffer[0] | (buffer[1] << 8) | (buffer[2] << 16);
        if (buffer.length < 4 + len) break;
        const seq = buffer[3];
        const payload = buffer.subarray(4, 4 + len);
        buffer = buffer.subarray(4 + len);
        await tanganiPaket(seq, payload);
        if (socket.destroyed) return;
      }
    }

    async function tanganiPaket(seq, payload) {
      if (!selesaiHandshake) {
        // Handshake response41 dari klien.
        const r = new Pembaca(payload);
        r.uint32(); // capability klien
        r.uint32(); // max packet
        r.uint8(); // charset
        r.bytes(23);
        r.nullString(); // username
        r.lenenc(); // auth response (lenenc — tidak diverifikasi)
        const dbAwal = r.nullString(); // database awal (bila CONNECT_WITH_DB)
        if (dbAwal) await pakaiSkema(dbAwal);
        selesaiHandshake = true;
        socket.write(paketOk(seq + 1));
        return;
      }

      const perintah = payload[0];
      const body = payload.subarray(1);

      switch (perintah) {
        case 0x01: {
          // COM_QUIT
          socket.end();
          return;
        }
        case 0x02: {
          // COM_INIT_DB
          await pakaiSkema(body.toString("utf8"));
          socket.write(paketOk(seq + 1));
          return;
        }
        case 0x0e: {
          // COM_PING
          socket.write(paketOk(seq + 1));
          return;
        }
        case 0x1b: {
          // COM_SET_OPTION (multi-statements on/off) — selalu izinkan.
          socket.write(paketOk(seq + 1));
          return;
        }
        case 0x1f: {
          // COM_RESET_CONNECTION
          socket.write(paketOk(seq + 1));
          return;
        }
        case 0x11: {
          // COM_CHANGE_USER — dipakai mysql2 `changeUser({ database })`.
          const r = new Pembaca(body);
          r.nullString(); // username
          r.lenenc(); // auth response
          const dbBaru = r.nullString();
          if (dbBaru) await pakaiSkema(dbBaru);
          socket.write(paketOk(seq + 1));
          return;
        }
        case 0x03: {
          // COM_QUERY
          const sql = body.toString("utf8");
          await jalankan(() => eksekusiQuery(sql, seq));
          return;
        }
        default: {
          socket.write(paketErr(seq + 1, 1047, `Unknown command: ${perintah}`));
        }
      }
    }

    async function pakaiSkema(nama) {
      await jalankan(async () => {
        await db.exec(`USE \`${nama.replace(/`/g, "``")}\``);
        skema = nama;
      });
    }

    async function eksekusiQuery(sql, seq) {
      let hasil;
      try {
        hasil = await db.exec(sql);
      } catch (err) {
        const errno = typeof err.errno === "number" ? err.errno : 1064;
        if (!socket.destroyed) socket.write(paketErr(seq + 1, errno, err.message, err.sqlState));
        return;
      }
      if (!Array.isArray(hasil)) hasil = [hasil];
      let s = seq + 1;
      for (let i = 0; i < hasil.length; i++) {
        const lebih = i < hasil.length - 1;
        const status = SERVER_STATUS_AUTOCOMMIT | (lebih ? SERVER_MORE_RESULTS : 0);
        const h = hasil[i] || {};
        const punyaKolom = Array.isArray(h.fields) && h.fields.length > 0;
        if (punyaKolom) {
          socket.write(paket(s++, tulisLenenc(h.fields.length)));
          for (const f of h.fields) socket.write(paket(s++, kolomKeWire(f, skema)));
          socket.write(paketEof(s++)); // akhir daftar kolom
          for (const row of h.rows || []) {
            const sel = h.fields.map((f) => nilaiKeBuffer(row[f.name]));
            socket.write(paket(s++, Buffer.concat(sel)));
          }
          socket.write(paketEof(s++, status)); // akhir baris
        } else {
          socket.write(
            paketOk(s++, {
              affected: h.affectedRows || 0,
              insertId: h.insertId || 0,
              status,
            }),
          );
        }
      }
    }

    // Kirim handshake pertama.
    socket.write(paket(0, handshakePayload(id)));
  })
  .listen(PORT, HOST, () => {
    console.log(`mysql-bridge siap di ${HOST}:${PORT} (MySQL ${VERSI_SERVER})`);
  });
