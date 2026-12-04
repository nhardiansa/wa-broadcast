# Technical Design Document
## WA Broadcast Bot — Phase 1

**Version:** 1.4
**Last Updated:** 4 Desember 2026
**Status:** Draft
**Menyertai:** [PRD.md](PRD.md) v1.2

### Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0 | 4 Des 2026 | Draft awal. Baseline arsitektur bot, ERD SQLite + spreadsheet, kontrak `!sync` dan `!bcp`, integrasi pipeline broadcast yang sudah ada, strategi test dan migrasi |
| 1.1 | 4 Des 2026 | Diagram System Architecture diganti dari ASCII ke Mermaid flowchart |
| 1.2 | 4 Des 2026 | Keputusan terbuka ditetapkan: gate clearDelivery, tanpa batas penerima, tanpa !bclist |
| 1.3 | 4 Des 2026 | Normalisasi nomor menerima awalan `8…` (tanpa nol) selain `08…`, `+628…`, dan `628…` |
| 1.4 | 4 Des 2026 | Pratinjau menampilkan seluruh penerima dalam beberapa pesan, konfirmasi di pesan terakhir, batas chat pribadi diperjelas, status `sending` untuk hasil tidak diketahui, dan larangan broadcast bersamaan |

> **Catatan ruang lingkup dokumen:** Dokumen ini menjelaskan **keputusan teknis dan kontrak data**. Perilaku produk ada di `PRD.md`; urutan pekerjaan dan checklist ada di `TASKS.md`. Bagian baseline mendokumentasikan sistem yang sudah berjalan agar keputusan baru dinilai terhadap kondisi nyata, bukan asumsi.

---

## Table of Contents

1. [Prinsip Desain](#prinsip-desain)
2. [System Architecture](#system-architecture)
3. [Database Design](#database-design)
4. [Spreadsheet Contract](#spreadsheet-contract)
5. [Command & State Contract](#command--state-contract)
6. [Sync Personal](#sync-personal)
7. [Broadcast Pipeline](#broadcast-pipeline)
8. [Delivery Status Write-Back](#delivery-status-write-back)
9. [File Structure](#file-structure)
10. [Security](#security)
11. [Performance](#performance)
12. [Testing Strategy](#testing-strategy)
13. [Migration & Deployment](#migration--deployment)
14. [Known Limitations & Decisions](#known-limitations--decisions)

---

## Prinsip Desain

1. **Satu pipeline broadcast.** Broadcast grup dan personal memakai `runBroadcast` yang sama. Yang berbeda hanya sumber penerima dan cara JID dihitung. Tidak ada engine kedua.
2. **Snapshot, bukan baca langsung.** `!bcp` selalu memakai hasil `!sync` terakhir yang tersimpan lokal, sehingga pratinjau dan pengiriman tidak bisa memakai daftar yang berbeda. Spreadsheet tetap sumber kebenaran daftar, tetapi hanya dibaca saat `!sync`.
3. **SQLite sumber kebenaran status kirim.** `status_delivery` di spreadsheet adalah cermin yang bisa gagal ditulis; kegagalan itu tidak boleh mengubah status di SQLite atau memicu kirim ulang.
4. **Daftar personal tidak pernah diubah bot.** Bot hanya menulis satu kolom, `status_delivery`. Nomor, nama, urutan, dan baris tetap milik owner.
5. **Aman dari salah grup.** `!bcp` hanya menerima perintah dari chat pribadi. Daftar nomor tidak boleh pernah muncul di grup.
6. **Gagal dengan jelas.** Kalau daftar personal belum tersinkron, `!bcp` ditolak — tidak ada fallback diam-diam ke snapshot lama.
7. **Bahasa Inggris untuk kode, Indonesia untuk owner.** Nama tabel, kolom, fungsi, dan file Bahasa Inggris; seluruh teks bot Bahasa Indonesia.

---

## System Architecture

### High-Level

```mermaid
flowchart TD
    Owner["Owner via WhatsApp<br/>perintah dari chat pribadi"] -->|"perintah"| Router["Router<br/>src/index.js"]
    Router -->|"!sync"| Sync["Sync Hub<br/>grup + personal"]
    Sync --> GroupRegistry["Group Registry<br/>existing"]
    Sync --> ContactsRegistry["Contacts Registry<br/>baru"]
    GroupRegistry --> RegistryFile["Excel / Google Sheets"]
    ContactsRegistry --> RegistryFile
    ContactsRegistry -->|"hasil normalisasi"| Snapshot["Contacts Snapshot<br/>rows + revision"]
    Router -->|"!broadcast"| Preview["Pratinjau + PlanStore"]
    Router -->|"!bcp"| Preview
    GroupRegistry -->|"daftar grup per tag"| Preview
    Snapshot -->|"daftar kontak"| Preview
    Preview -->|"!yes"| Engine["Broadcast Engine<br/>jeda + progres"]
    Router -->|"!resume / !abort"| Engine
    Engine --> Sender["Sender<br/>teks / gambar / dokumen"]
    Sender --> Recipients["Penerima WhatsApp"]
    Engine --> DB["SQLite<br/>broadcasts + items"]
    Engine -->|"onItemDone"| Status["Delivery Status Writer"]
    Status --> ContactsRegistry
```

### Lapisan

| Lapisan | Tanggung jawab |
|---|---|
| Router (`src/index.js`) | Filter owner, parse perintah, pilih handler |
| Command handler (`src/commands/`) | Validasi konteks chat, susun balasan, koordinasi |
| Registry (`src/registry/`) | Baca/tulis daftar grup dan kontak dari Excel atau Google Sheets |
| Snapshot (`src/registry/contacts-snapshot.js`) | Simpan hasil sync personal + revisi daftar |
| PlanStore (`src/commands/plans.js`) | Rencana di memori, korelasi lewat id pesan pratinjau |
| Engine (`src/broadcast/engine.js`) | Iterasi penerima, jeda, update SQLite, progres |
| Sender (`src/broadcast/sender.js`) | Kirim teks/gambar/dokumen ke JID |
| Delivery status (`src/registry/delivery-status.js`) | Tulis `status_delivery` per nomor tanpa menggagalkan broadcast |

### Alur perintah personal

```
owner: !sync
  → syncGroups (existing)          → laporan grup
  → syncContacts (baru)            → snapshot + revisi → laporan kontak
       gagal? → snapshot lama ditandai tidak valid; !bcp ditolak

owner: reply konten + !bcp
  → cek chat pribadi               → tolak dari grup
  → baca snapshot                  → tidak ada/kedaluwarsa? tolak
  → PlanStore.create({type:'contact', recipients, revision, chatJid})
  → balas pratinjau (jumlah, duplikat, nomor invalid, waktu sync)

owner: reply pratinjau + !yes
  → validasi plan + revisi + tidak ada broadcast in_progress
  → kosongkan status_delivery daftar yang disetujui (jika gagal → batal)
  → INSERT broadcasts(target_type='contact') + items (transaksi)
  → runBroadcast → progres → ringkasan
```

---

## Database Design

### ERD

```mermaid
erDiagram
    broadcasts ||..|{ broadcast_items : "berisi penerima"

    broadcasts {
        INTEGER id PK
        TEXT tag "tag grup; string kosong untuk personal"
        TEXT status "in_progress, completed, aborted"
        TEXT content_type "text, image, document"
        TEXT content_text
        TEXT media_cache_path
        TEXT media_mimetype
        TEXT media_filename
        INTEGER total
        INTEGER sent
        INTEGER failed
        TEXT replied_message_id
        TEXT target_type "group atau contact (baru)"
        TEXT created_at
        TEXT completed_at
    }

    broadcast_items {
        INTEGER id PK
        INTEGER broadcast_id FK
        TEXT group_id "JID tujuan: grup atau personal"
        TEXT group_name "nama grup, nama kontak, atau nomor"
        TEXT status "pending, sending, sent, failed, skipped"
        TEXT sent_at
        TEXT error
    }

    media_cache {
        INTEGER id PK
        TEXT message_id
        TEXT file_path
        TEXT mimetype
        TEXT filename
        TEXT created_at
    }
```

**Catatan ERD:** `media_cache` berdiri sendiri dan hanya dipakai untuk menyimpan media pesan sumber sebelum broadcast. `broadcasts` tidak menyimpan FK ke `media_cache`; yang disimpan adalah salinan path dan metadata hasil unduhan di `handleYes`.

### Migrasi `target_type`

Skema dibuat lewat `CREATE TABLE IF NOT EXISTS`, sehingga database lama tidak otomatis mendapat kolom baru. `initSchema` perlu langkah idempotent:

```js
// src/db/schema.js — tambahan
function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(db) {
  db.exec(SQL);
  ensureColumn(db, 'broadcasts', 'target_type', "TEXT NOT NULL DEFAULT 'group'");
}
```

- Baris lama otomatis menjadi `'group'`.
- Kode baru wajib mengisi `target_type` secara eksplisit saat insert; nilai default hanya untuk data historis.
- Tidak ada perubahan pada `broadcast_items`: `group_id` menyimpan JID tujuan apa pun, `group_name` menyimpan label tampilan.

### Aturan query

- Hanya boleh ada satu baris `in_progress` (grup atau personal). Resume/abort mengambil baris itu dan memakai `target_type` untuk menyusun pesan serta ringkasan.
- `handleYes` untuk grup maupun personal menolak broadcast baru selama masih ada baris `in_progress`. Pengambilan keputusan dan pembuatan broadcast harus diserialkan agar dua konfirmasi bersamaan tidak lolos pemeriksaan.
- Status per nomor untuk write-back diambil dari `broadcast_items` broadcast yang sedang berjalan; tidak perlu tabel status terpisah.

---

## Spreadsheet Contract

### Tab `Personal Broadcast Contacts`

| Kolom | Tipe | Ditulis | Keterangan |
|---|---|---|---|
| `contact_number` | teks | owner | Wajib. Nomor apa adanya (`08…`, `8…`, `+62…`, `62…`) |
| `contact_name` | teks | owner | Opsional |
| `status_delivery` | teks | bot | `✅`, `❌`, atau kosong |

- Nama tab dapat dikonfigurasi lewat `contacts_sheet_name`, default `Personal Broadcast Contacts`.
- Header dicocokkan **berdasarkan nama kolom**, bukan posisi (pola yang sama dengan `ExcelRegistry.syncGroups`), sehingga owner boleh menambah kolom lain di kanan.
- Kolom tambahan milik owner tidak boleh dihapus atau ditimpa saat bot menulis status.
- Baris tanpa `contact_number` dilewati. Baris dengan nomor tidak valid masuk laporan, tidak dikirim.

### Normalisasi nomor

```js
// src/registry/phone.js
function normalizeNumber(raw) {
  const input = String(raw ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(input)) return null;
  if (input.startsWith('+') && !/^\+62/.test(input)) return null;
  const digits = input.replace(/[^\d]/g, '');
  if (!digits) return null;
  let n = digits;
  if (n.startsWith('08')) n = '62' + n.slice(1);      // 0812… → 62812…
  else if (n.startsWith('620')) n = '62' + n.slice(3); // 620812… → 62812…
  else if (n.startsWith('8')) n = '62' + n;            // 812…  → 62812…
  if (!/^62\d{8,13}$/.test(n)) return null;            // total 10–15 digit
  return n;
}

function toJid(normalized) {
  return `${normalized}@s.whatsapp.net`;
}
```

- Input berhuruf dan kode internasional selain `+62` ditolak; spasi, titik, tanda hubung, dan tanda kurung dapat dipakai sebagai pemisah. `jid` dihitung sekali saat sync dan disimpan di snapshot; pengiriman tidak mengulang normalisasi.
- Format target mengikuti `sendMessage` Baileys v7: `s.whatsapp.net` (bukan `@c.us` lama). Verifikasi ulang terhadap versi Baileys yang terpasang sebelum rilis.
- Duplikat dinilai dari `normalized`, sehingga `0812…`, `812…`, `62812…`, dan `+62812…` dianggap satu penerima. Baris pertama yang dipakai; nama pertama yang tidak kosong dipilih.

---

## Command & State Contract

### Perintah baru `!bcp`

| Aspek | Kontrak |
|---|---|
| Di mana | Hanya chat pribadi: self-chat akun broadcast atau DM owner ↔ akun broadcast |
| Bentuk | Reply pesan konten dengan `!bcp` (tanpa argumen; tidak ada tag) |
| Ditolak di grup | `!bcp hanya bisa dipakai dari chat pribadi.` |
| Butuh snapshot | Tidak ada snapshot valid → `Belum ada daftar personal. Jalankan !sync dulu.` |
| Hasil | Pesan pratinjau; plan disimpan di `PlanStore` dengan id pesan pratinjau terakhir |

### Aturan "chat pribadi yang benar"

`!bcp` dan `!yes` hanya diterima bila chat adalah salah satu dari:

- self-chat akun broadcast, atau
- DM antara owner dan akun broadcast.

DM dengan nomor lain ditolak, termasuk saat owner mengetik perintah di chat dengan orang lain. Helper `isPrivateOwnerChat(msg, sock, config, lidMap)` mengembalikan `true` hanya untuk dua kasus itu. Pembanding memakai nomor/JID yang dinormalisasi agar akun `@lid` tetap dikenali; `sock.user` dipakai untuk mengenali self-chat.

Format pratinjau:

```
Rencana broadcast personal — 12 penerima (sync: 4 Des 2026 14:03) — bagian 1/2
Dilewati: 1 duplikat, 1 nomor tidak valid

1. Budi — 62812xxxxxxx
2. 62813xxxxxxx
...
Perkiraan waktu: ~15 menit.

Reply !yes untuk kirim, !cancel untuk batal.
```

- Seluruh penerima valid ditampilkan. Bila daftar melebihi batas satu pesan, kirim beberapa pesan bernomor urut (mis. `Bagian 1/3`); tidak ada nomor yang dipotong atau diringkas.
- Plan baru berstatus `pending` setelah seluruh bagian pratinjau terkirim. `planMessageId` diisi id **pesan terakhir**; membalas bagian lain ditolak dengan arahan ke pesan terakhir.
- Jika salah satu bagian gagal dikirim, plan dibatalkan dan owner diminta mengulang `!bcp`.
- Nomor tidak valid dirangkum terpisah agar owner memeriksa tab; nomor itu tidak dicampur dengan daftar penerima valid.

### Perubahan `PlanStore`

```js
// src/commands/plans.js — bentuk plan baru (grup tetap kompatibel)
{
  id, owner, contentMessage,
  type: 'group' | 'contact',
  recipients,        // kontak: [{number, jid, name}]
  tag,               // grup: tag; kontak: null
  revision,          // kontak: hash daftar nomor saat pratinjau dibuat
  chatJid,           // chat pribadi tempat pratinjau dibuat
  status: 'draft' | 'pending' | 'cancelled' | 'confirmed',
  previewMessageIds, // kontak: id semua bagian pratinjau, urut kirim
  planMessageId,     // id bagian terakhir (korelasi !yes)
  createdAt
}
```

- `create()` menerima `type`, `recipients`, `revision`, `chatJid`. Plan grup tetap memakai field `groups`; implementasi menjaga kompatibilitas test lama. Plan kontak mulai `draft`, berubah `pending` setelah semua bagian pratinjau terkirim.
- `invalidateByType('contact', reason)` menandai plan personal `pending` sebagai `cancelled` dan menyimpan alasan, lalu balasan `!yes` menolak dengan alasan tersebut.

### `!sync` gabungan

`handleSync` menjalankan dua tahap independen:

1. **Grup** — perilaku sekarang (fetch roster 3× retry, sync registry 3× retry).
2. **Personal** — baca tab kontak dari backend aktif, normalisasi, tulis snapshot, hitung revisi.

Aturan:

- Kegagalan grup tidak menghalangi sync personal, dan sebaliknya.
- Sync personal **selalu** menimpa snapshot saat berhasil. Snapshot tidak pernah dibiarkan "setengah".
- Jika sync personal berhasil dan revisi berubah, seluruh plan personal `pending` dibatalkan.
- Jika sync personal gagal, snapshot ditandai `stale: true` (bukan dihapus) dan `!bcp` menolak memakainya. Data lama tetap ada untuk diagnosa.
- Laporan gabungan:

```
Sync selesai:
• Grup: +2 baru, 3 diperbarui, 1 inactive (total 45)
• Personal: 12 dimuat, 1 duplikat, 1 nomor tidak valid
```

Bila personal gagal:

```
Sync grup selesai: +2 baru, 3 diperbarui, 1 inactive.
Sync personal gagal: <alasan>. Perbaiki lalu jalankan !sync lagi; !bcp dinonaktifkan sampai berhasil.
```

### Snapshot personal

File: `contacts_cache_file` (default `data/contacts-cache.json`).

```json
{
  "synced_at": "2026-12-04T07:03:00.000Z",
  "revision": "sha1:6f1c…",
  "stale": false,
  "rows": [
    { "number": "62812xxxxxxx", "jid": "62812xxxxxxx@s.whatsapp.net", "name": "Budi" }
  ],
  "invalid": [{ "row": 7, "value": "12ab", "reason": "Format nomor tidak valid" }],
  "stats": { "total": 14, "valid": 12, "duplicates": 1, "invalid": 1 }
}
```

- `revision` = hash dari daftar `number` yang sudah dinormalisasi dan diurutkan. Perubahan **nama** tidak mengubah revisi, karena tidak mengubah tujuan kirim.
- Snapshot disimpan oleh kode yang sama untuk kedua backend, sehingga `!bcp` tidak peduli backend mana yang aktif.
- `stale: true` hanya dipakai saat sync terakhir gagal; `!bcp` menolak selama `stale` atau belum ada file.

---

## Sync Personal

### Interface

```js
// src/registry/contacts-interface.js
class ContactsRegistry {
  async readContacts() {}                   // → [{ raw_number, name }]
  async clearDelivery(rows) {}              // rows: [{ number }]
  async writeDelivery(updates) {}           // updates: [{ number, status: '✅' | '❌' }]
}
```

- `readContacts()` mengembalikan baris mentah; normalisasi dan dedupe dilakukan satu kali di `syncContacts`, bukan di backend.
- `clearDelivery()` dan `writeDelivery()` mencocokkan baris berdasarkan nomor yang dinormalisasi, bukan indeks baris.

### Backend Excel

- File: `groups_file` yang sama (`data/groups.xlsx`), worksheet `Personal Broadcast Contacts`.
- Jika worksheet belum ada: `readContacts()` mengembalikan `[]` disertai status `missingSheet`, dan `syncContacts` melaporkan "sheet belum ada". Bot **tidak** membuat worksheet — owner yang menyiapkannya.
- Baca/tulis memakai ExcelJS dengan pola header-by-name yang sama seperti `ExcelRegistry`.
- Saat menulis status, workbook dibaca ulang, hanya sel `status_delivery` pada baris yang cocok yang diubah, lalu disimpan. File yang sedang terbuka di Excel akan gagal (`EBUSY`/lock) — dilaporkan sebagai kegagalan write-back, bukan kegagalan kirim.
- `clearDelivery()` menulis string kosong pada seluruh baris yang disetujui.

### Backend Google Sheets

- Tab yang sama di spreadsheet yang sudah dipakai `Groups`; Apps Script menjadi perantara.
- **Action baru di `src/registry/sheets-appsscript.gs`:**
  - `getContacts` — membaca tab, mengembalikan `{ ok, rows: [{ contact_number, contact_name }] }`. Sheet tidak ada → `{ ok: false, error: 'sheet not found' }`.
  - `updateDelivery` — menerima `{ updates: [{ number, status_delivery }] }`, mencocokkan nomor setelah normalisasi, menulis hanya kolom `status_delivery`, lalu mengembalikan `{ ok, updated, missing }`.
  - `clearDelivery` — bentuk sama dengan `updateDelivery`, nilai status string kosong.
- **Wajib:** perubahan `.gs` butuh konfirmasi owner lebih dulu (aturan `AGENTS.md`), README bagian "Migrasi Excel → Google Sheets" diperbarui, dan owner diingatkan **redeploy** (Manage deployments → New version), bukan sekadar Save.
- Client (`SheetsContactsRegistry`) memakai pola `_post()` yang sudah ada: timeout 30 detik, error non-`ok` dilempar sebagai `Error` dengan pesan dari Apps Script.
- Preservasi kolom tambahan owner (kolom G+ pada tab `Groups`) harus tetap bekerja; logika yang sama diterapkan untuk tab kontak.

### Urutan di `handleSync`

1. Fetch + sync grup (existing, 3× retry).
2. `registry.readContacts()` (backend aktif).
3. Normalisasi + dedupe + hitung revisi.
4. Tulis snapshot (`stale: false`), bandingkan revisi lama.
5. Jika revisi berubah → `planStore.invalidateByType('contact', 'Daftar personal berubah setelah sync.')`.
6. Balas laporan gabungan.

---

## Broadcast Pipeline

### `handleBcp` (`src/commands/bcp.js`)

1. `isPrivateOwnerChat(msg, sock, config, lidMap)` → tolak bila bukan self-chat atau DM owner–bot.
2. Ambil quoted message (`getQuotedMsg`); wajib ada, karena isi broadcast adalah pesan yang di-reply.
3. Baca snapshot; `!exists` atau `stale` → tolak.
4. `rows.length === 0` → tolak.
5. `PlanStore.create({ type: 'contact', recipients: rows, revision, chatJid, contentMessage })` dengan status `draft`.
6. Susun seluruh daftar penerima tanpa memotong, pecah mengikuti batas panjang pesan, lalu kirim semua bagian sambil menyimpan id pesannya.
7. Jika semua bagian terkirim → simpan `previewMessageIds`, isi `planMessageId` dengan id bagian terakhir, ubah status menjadi `pending`.
8. Jika ada bagian gagal → batalkan plan dan balas kegagalan agar owner mengulang `!bcp`.

### `handleYes` untuk personal

Perubahan pada `src/commands/confirm.js`:

1. Ambil plan dari id pesan yang di-reply (existing).
2. Jika `plan.type === 'contact'`:
   - Pastikan `isPrivateOwnerChat(msg, sock, config, lidMap)` dan `msg.key.remoteJid === plan.chatJid`; jika tidak → tolak.
   - Pastikan `plan.revision === snapshot.revision` dan `stale === false`; jika tidak → `Daftar personal berubah. Buat !bcp baru.`
   - Pastikan tidak ada broadcast `in_progress` apa pun (grup maupun personal); jika ada → tolak agar `!resume` tidak ambigu.
   - `clearDelivery` untuk seluruh nomor yang disetujui. **Jika gagal → jangan mulai broadcast**, balas alasannya. Keputusan ini mencegah `✅` lama disangka hasil baru.
3. Unduh media bila perlu (existing, dipakai bersama).
4. INSERT `broadcasts` dengan `target_type = 'contact'`, `tag = ''`, lalu `broadcast_items` dengan `group_id = jid` dan `group_name = name || number` dalam satu transaksi.
5. `planStore.remove`, lalu `runBroadcast` dengan sender existing.
6. Setelah engine selesai, laporkan ringkasan seperti grup.

`sendOne` **tidak berubah**: JID sudah final di `broadcast_items.group_id`.

### Status item dan penghentian

- Sebelum setiap percobaan kirim, item diubah `pending` → `sending` di SQLite; hasilnya kemudian `sent` atau `failed`.
- `sending` berarti hasil belum diketahui: proses berhenti setelah status ini ditulis tetapi sebelum hasil tercatat.
- `!resume` hanya memproses `pending`. Item `sending` yang tertinggal setelah proses berhenti tidak dikirim ulang, tidak ditulis ke spreadsheet, dan dilaporkan sebagai *hasil tidak diketahui*, termasuk saat tidak ada item `pending` lagi.
- Engine memeriksa status broadcast sebelum setiap pengiriman; setelah `!abort`, engine berhenti dan sisa item `pending` menjadi `skipped`.
- Hanya satu engine boleh berjalan pada satu waktu (`engineRunning`); `!resume` saat engine masih berjalan ditolak. `handleYes` menolak broadcast baru — grup maupun personal — selama ada baris `in_progress`.
- Aturan ini berlaku untuk kedua jenis broadcast agar perilaku `!resume` konsisten.

### `handleResume` / `handleAbort`

- Pilih satu-satunya baris `in_progress` beserta `target_type`; pesan menyebut jenisnya (`"Melanjutkan broadcast personal (5/12)…"`). Jika ada beberapa baris lama, jangan memilih secara diam-diam: laporkan konflik untuk diselesaikan owner.
- `!resume` menjalankan engine atas item `pending` dari broadcast itu; tidak membaca snapshot/sync baru.
- `!abort` menandai item `pending` → `skipped`, status broadcast → `aborted`. Pesan tidak boleh mengklaim pesan yang sedang dikirim sudah dibatalkan; sampaikan "pengiriman berikutnya dihentikan".
- `notifyInterrupted` di startup menyebut jenis broadcast, jumlah yang belum diproses, dan nomor dengan hasil tidak diketahui. Untuk personal, notifikasi dan laporan `!resume`/`!abort` hanya boleh muncul di self-chat atau DM owner–bot.

### Progres

Reuse `makeOnProgress` dengan label penerima:

- Personal: `group` diisi `name || number` sehingga keluar `[3/12] ✓ Budi` atau `[3/12] ✗ 62813… — timeout`.
- Kegagalan mengirim balasan progres tidak boleh menggagalkan broadcast; bungkus `onProgress` dengan try/catch yang mencatat ke console.

---

## Delivery Status Write-Back

Modul: `src/registry/delivery-status.js`

```js
// dipanggil dari engine per item (lewat callback) atau dari handleYes setelah item selesai
async function writeDeliveryStatus({ registry, targetType, number, ok }) {
  const status = ok ? '✅' : '❌';
  try {
    await registry.writeDelivery([{ number, status }]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
```

Aturan:

- **Hanya untuk `target_type === 'contact'`.** Broadcast grup tidak menyentuh spreadsheet.
- Dipanggil setelah status SQLite tersimpan. Status SQLite tidak pernah menunggu spreadsheet.
- Hanya hasil `sent` (`✅`) dan `failed` (`❌`) yang ditulis. Item `sending`/`skipped` tidak ditulis dan tetap kosong.
- Semua baris dengan nomor yang cocok diperbarui, bukan hanya baris pertama.
- Kegagalan dikumpulkan; saat broadcast selesai, ringkasan menambahkan:

```
Selesai: 10 terkirim, 2 gagal.
⚠️ Status di spreadsheet tidak lengkap: 3 baris gagal diperbarui (file terkunci). Status di database tetap benar.
```

- Nomor yang hilang saat `clearDelivery` membatalkan `!yes`; nomor yang hilang saat write-back dilaporkan sebagai `missing` dan tidak dianggap error broadcast.
- Tidak ada retry otomatis. Owner dapat memperbaiki file lalu menjalankan `!sync` — tetapi sync tidak menghitung ulang status; status hanya ditulis saat pengiriman.
- `clearDelivery` saat `!yes` memakai modul yang sama dengan nilai kosong.

> **Catatan implementasi:** engine saat ini tidak menerima callback per item selain `onProgress`. Tambahkan opsi `onItemDone({ item, ok, error })` di `runBroadcast` — dipanggil setelah update SQLite dan sebelum `onProgress`. Ini perubahan aditif yang tidak mengubah perilaku grup.

---

## File Structure

```
src/
├── registry/
│   ├── interface.js              (existing) GroupRegistry
│   ├── contacts-interface.js     (baru) ContactsRegistry
│   ├── contacts-excel.js         (baru) ExcelContactsRegistry
│   ├── contacts-sheets.js        (baru) SheetsContactsRegistry
│   ├── contacts-snapshot.js      (baru) baca/tulis snapshot + revisi
│   ├── phone.js                  (baru) normalizeNumber, toJid
│   ├── delivery-status.js        (baru) write-back status
│   ├── index.js                  (ubah) createContactsRegistry
│   ├── sheets-appsscript.gs      (ubah, butuh konfirmasi) getContacts/updateDelivery/clearDelivery
│   └── ...
├── commands/
│   ├── bcp.js                    (baru) handleBcp
│   ├── sync.js                   (ubah) dua tahap + laporan gabungan
│   ├── confirm.js                (ubah) cabang personal di handleYes/resume/abort
│   ├── parser.js                 (ubah) daftarkan !bcp
│   ├── plans.js                  (ubah) type/revision/chatJid + invalidateByType
│   ├── help.js                   (ubah) dokumentasi !bcp + status_delivery
│   └── ...
├── broadcast/
│   └── engine.js                 (ubah) opsi onItemDone, tanpa perubahan perilaku grup
├── db/
│   └── schema.js                 (ubah) ensureColumn target_type
└── index.js                      (ubah) route !bcp + buat contacts registry

test/
├── phone.test.js                 (baru)
├── contacts-snapshot.test.js     (baru)
├── contacts-excel.test.js        (baru)
├── contacts-sheets.test.js       (baru)
├── bcp.test.js                   (baru)
├── sync.test.js                  (ubah) laporan dua tahap
├── confirm.test.js               (ubah) cabang personal
└── ...
```

---

## Security

- **Privasi daftar:** `!bcp` ditolak di grup dan di DM dengan nomor lain; pratinjau hanya dikirim ke self-chat atau DM owner–bot. Tidak ada nomor yang ditulis ke console/log rutin.
- **Owner-only:** filter `isOwner` yang ada tetap satu-satunya gerbang; tidak ada perintah baru yang melewatinya.
- **Secret Sheets:** tetap di `config.json`/Script Property, tidak pernah dikirim ke chat atau log. Error dari Apps Script ditampilkan tanpa menyertakan secret.
- **File lokal:** snapshot berisi nomor telepon; simpan di `data/` yang sudah di-ignore git. Jangan commit `contacts-cache.json`.
- **Input spreadsheet tidak dipercaya:** nomor divalidasi ketat sebelum menjadi JID; nama di-escape sebagai teks biasa dalam pesan WhatsApp.

---

## Performance

- **Skala:** puluhan–ratusan nomor; waktu didominasi jeda 30–90 detik per penerima, bukan query.
- **Sync:** satu pembacaan tab + satu penulisan snapshot. Untuk Sheets, satu request `getContacts`; hindari request per baris.
- **Write-back:** satu request per penerima selesai. Dengan jeda ≥30 detik, frekuensi ini jauh di bawah kuota Apps Script. Jika nanti dirasa berat, gabungkan update per batch 10 penerima — belum perlu di Phase 1.
- **SQLite:** prepared statement yang sudah ada; tambahan satu `UPDATE broadcasts SET target_type` saat insert, tanpa query baru per item.
- **Pratinjau:** seluruh penerima ditampilkan, dipecah menjadi beberapa pesan bila perlu; tidak ada query tambahan.

---

## Testing Strategy

Test memakai `node --test` (pola existing). Semua test baru harus bisa jalan tanpa koneksi WhatsApp dan tanpa Google Sheets sungguhan (mock `fetch`).

### Unit

| Area | Kasus |
|---|---|
| `phone.js` | `0812…`/`812…`/`+62…`/`62…`/`620812…` → sama; spasi, titik, tanda hubung; terlalu pendek/panjang; huruf; string kosong |
| Snapshot | Revisi berubah saat nomor berubah, **tidak** berubah saat hanya nama berubah; `stale` disimpan; file rusak/absen |
| `plans.js` | `invalidateByType` hanya membatalkan plan `pending` bertipe kontak; plan grup tidak tersentuh |
| Parser | `!bcp` dikenali; tidak bertabrakan dengan `!broadcast` |
| Schema | Migrasi `target_type` idempotent pada DB lama; baris lama menjadi `group`; status `sending` diterima tanpa perubahan skema |

### Feature (mock registry + mock sock)

| Skenario | Harapan |
|---|---|
| `!bcp` dari grup | Ditolak, tidak ada plan dibuat |
| `!bcp` tanpa snapshot | Ditolak dengan arahan `!sync` |
| `!bcp` saat snapshot `stale` | Ditolak |
| `!bcp` dengan daftar kosong | Ditolak |
| `!sync` personal gagal | Grup tetap tersinkron; snapshot lama ditandai `stale`; laporan menyebut kegagalan |
| `!sync` mengubah daftar setelah pratinjau | Plan lama dibatalkan; `!yes` menolak |
| `!yes` dari chat berbeda | Ditolak |
| `!yes` saat clearDelivery gagal | Broadcast tidak dimulai; tidak ada baris `broadcasts` baru |
| `!yes` sukses | Baris `broadcasts.target_type='contact'`, item berisi JID; status lama dikosongkan |
| Status per item | `onItemDone` menulis `✅`/`❌`; kegagalan write-back tidak mengubah status SQLite |
| Baris dipindah di spreadsheet | Status ditulis ke nomor yang benar (bukan posisi) |
| `!resume` | Hanya item `pending`; tidak membaca snapshot baru |
| `!abort` | Item tersisa `skipped`; pesan tidak mengklaim pesan berjalan dibatalkan |
| Dua broadcast personal bersamaan | Yang kedua ditolak |
| `!bcp` dari DM dengan nomor lain | Ditolak |
| Pratinjau panjang | Terkirim beberapa bagian; plan hanya `pending` setelah bagian terakhir |
| Bagian pratinjau gagal | Tidak ada plan `pending` |
| Proses mati setelah item `sending` | `!resume` tidak mengirim ulang; nomor dilaporkan hasil tidak diketahui |
| `!abort` saat engine berjalan | Item berikutnya tidak dikirim |
| Broadcast grup berjalan lalu `!bcp` | Ditolak sampai broadcast grup selesai atau dibatalkan |
| Dua baris dengan nomor sama saat write-back | Kedua baris diperbarui |

### Regresi

- Seluruh test grup yang ada tetap hijau tanpa perubahan perilaku.
- Broadcast grup tidak pernah memanggil `ContactsRegistry` atau write-back.
- `ExcelRegistry.syncGroups` tetap mempertahankan kolom owner dan tag.

---

## Migration & Deployment

1. **Config baru:** `contacts_cache_file` (default `data/contacts-cache.json`), `contacts_sheet_name` (default `Personal Broadcast Contacts`). `config.example.json` diperbarui; config lama tetap valid karena ada default.
2. **Database:** jalankan `initSchema` (idempotent) saat bot start — kolom `target_type` ditambahkan tanpa migrasi manual.
3. **Spreadsheet:** owner membuat tab `Personal Broadcast Contacts` dengan tiga kolom. Bot tidak membuatkannya.
4. **Apps Script:** deploy versi baru setelah `.gs` diperbarui; URL Web App dipertahankan (Manage deployments → edit → New version).
5. **Backup:** sarankan menyalin `broadcast.db` dan `contacts-cache.json` sebelum upgrade pertama.
6. **Rollback:** kode lama mengabaikan kolom `target_type`; tidak ada perubahan destruktif pada tabel. Menghapus kolom tidak diperlukan.

---

## Known Limitations & Decisions

**Batasan yang diterima:**

- **Hasil kirim bisa tidak diketahui.** Jika proses mati setelah percobaan kirim tetapi sebelum hasil tercatat, item tetap `sending` dan tidak dikirim ulang. Owner harus memeriksa nomor itu manual; `status_delivery` tetap kosong.
- **LID.** Sebagian chat WhatsApp memakai identitas `@lid`; pengiriman ke alamat berbasis nomor perlu diverifikasi dengan akun uji sebelum rilis.
- **`@c.us` vs `@s.whatsapp.net`.** Baileys v7 menormalisasi JID ke `s.whatsapp.net`; helper diterapkan agar perbedaan domain tidak tersebar di kode.
- **Status spreadsheet bisa tertinggal** saat file Excel terkunci atau Sheets tidak dapat diakses; status di SQLite tetap benar.
- **Satu broadcast personal aktif** pada satu waktu; broadcast grup yang sedang berjalan juga memblokir `!bcp` baru.
- **Tanpa retry otomatis** untuk `❌`, sesuai PRD.

**Keputusan yang sudah ditetapkan (4 Desember 2026):**

1. **Broadcast tidak dimulai bila pengosongan status lama gagal.** Jika `clearDelivery` gagal, `!yes` dibatalkan dengan pesan kesalahan; owner memperbaiki akses spreadsheet lalu mengulang konfirmasi.
2. **Tanpa batas jumlah penerima.** Tidak ada batas keras di kode; pratinjau menampilkan jumlah total dan estimasi durasi agar owner menilai sendiri.
3. **`!bclist` tidak termasuk Phase 1.** Melihat isi snapshot cukup lewat pratinjau `!bcp`. Perintah tambahan ditunda ke fase berikutnya.
4. **Pratinjau menampilkan seluruh penerima.** Daftar dipecah menjadi beberapa pesan bila perlu; `!yes` harus membalas pesan bagian terakhir.
5. **Hasil tidak diketahui tetap kosong.** Nomor dilaporkan di ringkasan dan tidak dikirim ulang otomatis.
6. **Broadcast grup dan personal tidak berjalan bersamaan.** Selesaikan atau batalkan yang aktif sebelum memulai jenis lain.
