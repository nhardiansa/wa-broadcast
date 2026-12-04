# Phase 1 Implementation Tasks

Checklist implementasi **Broadcast ke Personal Chat (`!bcp`)**. Dokumen ini melengkapi [PRD.md](PRD.md) v1.2 dan [DESIGN.md](DESIGN.md) v1.4.

**Status:** Spesifikasi disetujui owner (4 Des 2026, commit `149a45a`). Implementasi dimulai dari §2 — Fondasi Data.
**Aturan:** Kerjakan berurutan sesuai dependensi setelah spesifikasi terbaru disetujui. Catat perubahan perilaku di PRD/DESIGN terlebih dahulu.

---

## 0. Alur Eksekusi Fitur (Spec-First)

| Tahap | Isi | Deliverable |
|---|---|---|
| A. Spesifikasi | Perilaku di `PRD.md`, keputusan teknis di `DESIGN.md`, checklist di dokumen ini. Tanpa kode. | Spesifikasi lengkap untuk direview owner. |
| B. Checkpoint | Owner membaca dan menyetujui spesifikasi; keputusan terbuka ditutup. | Persetujuan eksplisit + tanggal di dokumen ini. |
| C. Implementasi | Kode, test, pembaruan README, dan quality gate. | Fitur berfungsi dengan test hijau. |

Status per fitur:

- [x] Broadcast personal — spesifikasi (`PRD.md` + `DESIGN.md`)
- [x] Broadcast personal — revisi spesifikasi disetujui owner
- [ ] Broadcast personal — implementasi

Aturan: bug fix dan perubahan kecil boleh langsung dikerjakan tanpa tahap spesifikasi, tetapi tetap dicatat di bagian catatan bila mengubah perilaku.

---

## 1. Dokumentasi dan Keputusan

- [x] Tulis `PRD.md` baseline + spesifikasi broadcast personal (commit `0bb9a02`).
- [x] Tulis `DESIGN.md`: arsitektur, ERD Mermaid, kontrak registry/snapshot/perintah, strategi test (commit `40e1127`).
- [x] Ganti diagram System Architecture ke Mermaid (DESIGN v1.1).
- [x] Tetapkan keputusan terbuka: gate `clearDelivery`, tanpa batas penerima, tanpa `!bclist` (DESIGN v1.2, 4 Des 2026).
- [x] Tambahkan aturan commit dan workflow dokumentasi di `AGENTS.md`.
- [x] Tinjau ulang `TASKS.md` ini oleh owner — disetujui 4 Des 2026 (spesifikasi di commit `149a45a`).

---

## 2. Fondasi Data

### Database

- [x] Tambahkan `ensureColumn(db, table, column, definition)` di `src/db/schema.js`.
- [x] Jalankan `ensureColumn` untuk `broadcasts.target_type` (`TEXT NOT NULL DEFAULT 'group'`).
- [x] Pastikan `initSchema` idempotent pada database lama dan baru.
- [x] Test: DB lama tanpa kolom → migrasi berjalan; pemanggilan kedua tidak mengubah apa pun; baris lama terbaca `target_type = 'group'`.

### Normalisasi nomor

- [x] Buat `src/registry/phone.js`: `normalizeNumber(raw)` dan `toJid(normalized)`.
- [x] Aturan: `08…` dan `8…` → `628…`, `62…` dipertahankan, `620…` → `62…`, hanya digit, panjang total 10–15 digit.
- [x] Test: `0812…`, `812…`, `62812…`, dan `+62812…` menghasilkan nomor yang sama; masukan salah, terlalu pendek/panjang, string kosong, dan `null`.

### Config

- [x] Tambahkan `contacts_cache_file` (default `data/contacts-cache.json`) dan `contacts_sheet_name` (default `Personal Broadcast Contacts`) di `src/config.js`.
- [x] Perbarui `config.example.json`.
- [x] Pastikan config lama tanpa field baru tetap valid.
- [x] Test validasi config untuk tipe nilai yang salah.

### Snapshot

- [x] Buat `src/registry/contacts-snapshot.js`: `read()`, `write()`, `revisionOf(rows)`.
- [x] Format: `synced_at`, `revision`, `stale`, `rows[]`, `invalid[]`, `stats`.
- [x] `revision` hanya berubah bila daftar nomor berubah (nama tidak dihitung).
- [x] `stale: true` saat sync personal gagal; data lama dipertahankan untuk diagnosa.
- [x] Test: file absen/rusak, revisi berubah saat nomor berubah, revisi tetap saat hanya nama berubah, `stale` tersimpan.

### PlanStore

- [x] Perluas `create()` dengan `type`, `recipients`, `revision`, `chatJid` tanpa merusak plan grup.
- [x] Tambahkan `invalidateByType('contact', reason)` yang hanya membatalkan plan kontak berstatus `pending`.
- [x] Test: plan grup tidak tersentuh; plan kontak `cancelled` menyimpan alasan; `getByPlanMessageId` tetap bekerja.

**Catatan §2 (4 Des 2026):** `ensureColumn` memakai `PRAGMA table_info`; kode baru wajib mengisi `target_type` eksplisit saat insert (default hanya untuk baris historis). Default config diterapkan di `loadConfig`, jadi `config.json` lama tanpa field baru tetap valid tanpa diedit; nilai bertipe salah (bukan string / kosong) ditolak. `revision` snapshot berformat `sha1:<hex>` atas nomor ternormalisasi yang diurutkan — urutan baris dan perubahan nama tidak mengubah revisi. Plan kontak dibuat `draft` lalu menjadi `pending` via `markPending` setelah seluruh bagian pratinjau terkirim; plan grup tetap `pending` seperti sebelumnya. Test: 135 hijau.

---

## 3. Registry Kontak

### Interface dan factory

- [x] Buat `src/registry/contacts-interface.js` (`readContacts`, `clearDelivery`, `writeDelivery`).
- [x] Tambahkan `createContactsRegistry(config)` di `src/registry/index.js` dengan backend `excel`/`sheets`.

### Excel

- [x] Buat `src/registry/contacts-excel.js`.
- [x] Baca worksheet `contacts_sheet_name` berdasarkan nama header, bukan posisi.
- [x] Worksheet tidak ada → `readContacts()` mengembalikan penanda `missingSheet`; bot tidak membuat worksheet.
- [x] `clearDelivery`/`writeDelivery` hanya mengubah sel `status_delivery` pada baris yang nomornya cocok (setelah normalisasi).
- [x] Kolom tambahan milik owner tidak boleh hilang atau tertimpa.
- [x] File terkunci (`EBUSY`) → error yang jelas, bukan crash.
- [x] Test: header acak urutan, kolom tambahan, baris tanpa nomor, nomor tidak valid, write-back mempertahankan kolom lain, file terkunci.

### Google Sheets

- [x] Buat `src/registry/contacts-sheets.js` memakai pola `_post()` dan timeout 30 detik.
- [x] Action `getContacts` → `{ ok, rows }`; sheet tidak ada → `{ ok: false, error }`.
- [x] Action `updateDelivery` → menulis status berdasarkan nomor, mengembalikan `{ ok, updated, missing }`.
- [x] Action `clearDelivery` → nilai status string kosong.
- [x] Test dengan `fetch` mock: sukses, `ok: false`, timeout, JSON tidak valid, `missing` number.

### Apps Script (butuh konfirmasi)

- [x] **Minta konfirmasi owner sebelum mengubah `src/registry/sheets-appsscript.gs`.** — disetujui owner di sesi ini (4 Des 2026).
- [x] Tambahkan `getContacts`, `updateDelivery`, `clearDelivery` tanpa merusak `sync`/`migrate`.
- [x] Pertahankan perilaku preservasi kolom tambahan milik owner.
- [x] Perbarui README bagian "Migrasi Excel -> Google Sheets": tab personal, kolom, dan action baru.
- [x] Ingatkan owner untuk **redeploy** Apps Script (Manage deployments → New version), bukan sekadar Save.

**Catatan §3 (4 Des 2026):** `readContacts()` mengembalikan `{ rows, missingSheet }` (bukan array telanjang) agar backend bisa melaporkan tab yang belum ada tanpa membuatnya; setiap baris membawa indeks `row` untuk laporan nomor tidak valid. Pencocokan tulis memakai normalisasi nomor yang sama di bot dan di Apps Script, sehingga perbedaan format mengenai baris yang sama; semua baris duplikat diperbarui. Excel hanya menyimpan ulang workbook bila ada sel yang benar-benar berubah. `clearDelivery` mengembalikan `{ updated, missing }` seperti `writeDelivery`; pemanggil (§6) yang memutuskan `missing` menggagalkan konfirmasi. Test: 163 hijau (24 test baru).

---

## 4. Integrasi `!sync`

- [x] Buat `syncContacts` (baca → normalisasi → dedupe → invalid → revisi → snapshot).
- [x] Duplikat: baris pertama dipakai, nama pertama yang tidak kosong dipilih.
- [x] `handleSync` menjalankan tahap grup dan personal secara independen.
- [x] Kegagalan salah satu tahap tidak menggagalkan tahap lain.
- [x] Sync personal gagal → snapshot `stale: true`, `!bcp` ditolak, laporan menyebutkan alasannya.
- [x] Sync personal berhasil dan revisi berubah → seluruh plan kontak `pending` dibatalkan.
- [x] Laporan gabungan: baris grup dan baris personal terpisah, termasuk jumlah duplikat dan nomor tidak valid.
- [x] Test: grup sukses + personal gagal; grup gagal + personal sukses; keduanya gagal; revisi berubah membatalkan plan; revisi sama tidak membatalkan.

**Catatan §4 (4 Des 2026):** `syncContacts` ada di `src/commands/sync.js` dan mengembalikan `{ rows, invalid, stats, revision, revisionChanged }`; `stats.total` menghitung baris berisi nomor (valid + duplikat + invalid). Tahap grup dan personal dijalankan berurutan tanpa saling membatalkan; `handleSync` membalas satu pesan gabungan berisi baris grup, baris personal, dan hingga 5 nomor tidak valid pertama. Sync personal gagal memanggil `markStale()` yang mempertahankan `rows`, `revision`, dan `synced_at` lama sambil menandai `stale: true`. Jika `contactsRegistry` tidak diberikan (mis. pemanggil lama/test lama), `handleSync` tetap memakai laporan satu baris seperti sebelumnya. Jeda retry dapat di-inject lewat `sleepFn` agar test cepat. Test: 173 hijau.

---

## 5. Perintah `!bcp`

- [x] Daftarkan `!bcp` di `src/commands/parser.js`.
- [x] Buat `src/commands/bcp.js` (`handleBcp`).
- [x] Izinkan hanya self-chat dan DM owner–bot; tolak grup dan DM dengan orang lain, termasuk pesan yang dikirim akun bot sendiri.
- [x] Wajib reply pesan konten (`getQuotedMsg`).
- [x] Tolak bila snapshot tidak ada, `stale`, atau kosong.
- [x] Buat plan `type: 'contact'` + `planMessageId` dari pesan pratinjau.
- [x] Format pratinjau: jumlah penerima, waktu sync, jumlah duplikat/nomor invalid, estimasi durasi, dan seluruh penerima valid. Pecah menjadi beberapa pesan bila perlu dengan nomor urut berkelanjutan.
- [x] Jadikan plan dapat dikonfirmasi hanya setelah seluruh bagian terkirim; `!yes` membalas bagian terakhir. Kegagalan satu bagian membatalkan plan.
- [x] Daftarkan `!bcp` di `!help`.
- [x] Test: grup dan DM yang salah, snapshot tidak ada/stale/kosong, tanpa reply, daftar panjang di beberapa pesan, kegagalan bagian pratinjau, dan konfirmasi bagian terakhir.

**Catatan §5 (4 Des 2026):** `isPrivateOwnerChat` ada di `src/auth.js` dan menerima self-chat lewat nomor (`sock.user.id`) maupun LID (`sock.user.lid`), serta DM owner yang JID-nya di-resolve lewat `lidMap`. Pratinjau dipecah dengan anggaran 2800 karakter per bagian agar header/footer tetap di bawah batas satu pesan; header `bagian i/n` hanya muncul bila lebih dari satu bagian, dan footer `!yes` hanya di bagian terakhir. `previewMessageIds` menyimpan semua id bagian; `planMessageId` hanya id bagian terakhir, sehingga `!yes` ke bagian lain diarahkan ke bagian terakhir lewat `PlanStore.findByPreviewMessageId`. Selama §6 belum ada, `handleYes` untuk plan kontak membalas bahwa konfirmasi personal belum tersedia (bukan crash); cabang itu diganti di §6. Test: 187 hijau.

---

## 6. Konfirmasi, Pengiriman, Status

### Engine

- [x] Tambahkan opsi `onItemDone({ item, ok, error })` di `runBroadcast`, dipanggil setelah update SQLite dan sebelum `onProgress`.
- [x] Bungkus `onProgress` dengan try/catch agar kegagalan membalas progres tidak menggagalkan broadcast.
- [x] Catat `sending` sebelum percobaan kirim; hasil yang belum pasti tetap kosong di spreadsheet, dilaporkan, dan tidak diulang otomatis saat resume.
- [x] Cegah engine ganda dan konfirmasi grup/personal bersamaan; cek status sebelum tiap pengiriman agar abort menghentikan penerima berikutnya.
- [x] Test regresi alur grup dan uji crash saat `sending`, resume ganda, serta abort saat engine berjalan.

### Delivery status writer

- [x] Buat `src/registry/delivery-status.js` (`writeDeliveryStatus`) yang menulis `✅`/`❌` dan tidak melempar error.
- [x] Kumpulkan kegagalan write-back untuk ringkasan akhir.
- [x] Perbarui seluruh baris duplikat dengan nomor yang sama; nomor yang hilang saat `clearDelivery` menggagalkan konfirmasi.
- [x] Hanya aktif untuk `target_type === 'contact'`.
- [x] Test: sukses, gagal (file terkunci), `missing`, status SQLite tidak berubah saat write-back gagal.

### `handleYes` personal

- [x] Cabang `plan.type === 'contact'` di `src/commands/confirm.js`.
- [x] Validasi chat konfirmasi sama dengan `plan.chatJid`.
- [x] Validasi `plan.revision === snapshot.revision` dan `stale === false`.
- [x] Tolak konfirmasi grup maupun personal bila ada broadcast `in_progress`; serialkan konfirmasi yang datang bersamaan.
- [x] `clearDelivery` untuk seluruh nomor yang disetujui; **jika gagal, jangan mulai broadcast**.
- [x] INSERT `broadcasts` (`target_type = 'contact'`, `tag = ''`) + `broadcast_items` (`group_id = jid`, `group_name = name || number`) dalam satu transaksi.
- [x] Unduh media memakai jalur existing; kegagalan unduh membatalkan plan seperti grup.
- [x] Ringkasan akhir menyertakan peringatan write-back bila ada.
- [x] Test: chat salah, revisi berubah, clearDelivery gagal (tidak ada broadcast baru), sukses, dua broadcast personal bersamaan ditolak.

### Resume dan abort

- [x] `handleResume`/`handleAbort` mengenali `target_type` dan menyebut jenis broadcast di pesan.
- [x] `!resume` hanya memproses item `pending`; tidak membaca snapshot/sync baru.
- [x] Laporkan item `sending` sebagai hasil tidak diketahui, termasuk jika tidak ada item `pending`; laporan personal hanya di chat owner yang benar.
- [x] `!abort` menandai item `pending` menjadi `skipped` dan tidak mengklaim pesan yang sedang dikirim dibatalkan.
- [x] `notifyInterrupted` menyebut jenis broadcast dan jumlah belum diproses.
- [x] Test: resume personal melanjutkan sisa item, abort personal menyisakan item `skipped`, resume tidak mengulang item `failed`.

### Pengiriman

- [x] Pastikan `sendOne` tidak berubah dan menerima JID dari `broadcast_items.group_id`.
- [x] Verifikasi format JID (`@s.whatsapp.net`) terhadap versi Baileys yang terpasang.
- [x] Uji kirim manual ke satu nomor uji (termasuk akun yang memakai LID) sebelum rilis.

**Catatan §6 (4 Des 2026):** `runBroadcast` memakai lock modul `engineRunning` sehingga hanya satu engine berjalan; item diubah ke `sending` tepat sebelum `sendFn` dan hanya item `pending` yang diproses, jadi sisa `sending` dilaporkan sebagai hasil tidak diketahui dan tidak dikirim ulang. Status broadcast diperiksa ulang sebelum setiap item, dan `completed` hanya ditulis bila status masih `in_progress` (abort tidak tertimpa). `onItemDone`/`onProgress` yang melempar error hanya dicatat ke console. `writeDeliveryStatus` tidak pernah melempar; `createDeliveryTracker` mengumpulkan kegagalan dan nomor `missing` untuk ringkasan. `!yes` personal memvalidasi chat, revisi, `stale`, dan tidak adanya broadcast lain sebelum `clearDelivery`; kegagalan atau nomor hilang saat clear membatalkan plan tanpa membuat baris `broadcasts`. Resume/abort memilih satu-satunya baris `in_progress`, menolak konflik, dan untuk personal hanya berjalan di chat pribadi owner. Format JID diverifikasi lewat dokumentasi Baileys: `[kode negara][nomor]@s.whatsapp.net` tanpa `+`, sesuai keluaran `toJid()`; library lalu di-upgrade ke `7.0.1`. Uji kirim manual ke satu nomor uji berhasil (4 Des 2026). Test: 222 hijau.

---

## 7. Pengujian Manual

- [x] Siapkan tab `Personal Broadcast Contacts` dengan kolom benar dan beberapa nomor uji.
- [x] `!sync` menampilkan laporan grup + personal.
- [x] `!bcp` dari chat pribadi menampilkan pratinjau yang benar.
- [ ] `!bcp` dari grup ditolak.
- [x] `!yes` mengirim berurutan dengan jeda, status `✅` muncul di spreadsheet.
- [ ] Nomor gagal ditandai `❌`; ringkasan menyebut jumlah gagal.
- [ ] Edit tab lalu `!sync` → pratinjau lama tidak bisa dikonfirmasi.
- [x] Hapus satu baris setelah pratinjau → status untuk nomor lain tetap ditulis ke baris yang benar.
- [ ] Kunci file Excel / putus akses Sheets saat pengiriman → peringatan write-back muncul, status SQLite tetap benar, tidak ada kirim ulang.
- [ ] Matikan bot di tengah broadcast → start ulang → notifikasi → `!resume` melanjutkan sisa item.
- [ ] `!abort` menghentikan pengiriman berikutnya dan menandai sisa item.
- [ ] Broadcast grup lama tetap berjalan normal (regresi).

**Catatan §7 (4 Des 2026):** Owner menyatakan kebutuhan fitur sudah terpenuhi dengan uji yang dicentang di atas. Butir yang masih kosong (penolakan dari grup, penandaan `❌`, pembatalan pratinjau saat revisi berubah, kegagalan write-back, resume/abort setelah bot mati, regresi grup) **ditunda** atas keputusan owner dan belum diverifikasi di WhatsApp sungguhan. Perilaku tersebut sudah ditutup unit test, tetapi bukan pengganti uji manual.

---

## 8. Quality Gates

- [x] `bun run test` (atau `npm test`) hijau, termasuk seluruh test lama.
- [ ] Tidak ada nomor telepon nyata atau secret di test, log, atau commit.
- [x] README diperbarui: perintah `!bcp`, tab dan kolom personal, `status_delivery`, config baru.
- [x] `config.example.json` dan dokumentasi konfigurasi selaras.
- [ ] Smoke test pada backend `excel` dan `sheets`.
- [x] Review akhir diff: tidak ada perubahan tak sengaja pada alur grup.

**Catatan §8 (4 Des 2026):** README dan tabel referensi `config.json` diperbarui untuk `!bcp`; `config.example.json` sudah memuat `contacts_cache_file` dan `contacts_sheet_name` sehingga tidak perlu diubah. Review diff: `src/broadcast/sender.js` dan `src/registry/excel.js` tidak tersentuh, `src/commands/broadcast.js` hanya menambah ekspor helper. Smoke test backend `excel` dan `sheets` belum dijalankan sebagai satu rangkaian; `sheets` pernah diuji baca/sync langsung ke spreadsheet, `excel` baru lewat unit test. Butir nomor/secret sudah dibereskan: `test/auth.test.js`, `test/lidmap.test.js`, dan `test/wa-utils.test.js` memakai data fiktif (`6280000000001`, `6280000000002`, LID `100000000000001`, `100000000000002`), dan riwayat Git ditulis ulang pada 4 Des 2026 agar nomor lama tidak lagi ada di commit mana pun.

---

## 9. Definition of Done

- Owner dapat menyiapkan daftar nomor di tab `Personal Broadcast Contacts` pada Excel maupun Google Sheets.
- `!sync` memperbarui daftar grup dan personal, dengan laporan terpisah dan tanpa saling menggagalkan.
- `!bcp` hanya bisa dipakai dari chat pribadi, menampilkan pratinjau dari snapshot hasil sync terakhir.
- Perubahan daftar setelah pratinjau membatalkan pratinjau; daftar yang disetujui tidak berubah saat `!resume`.
- `!yes` mengosongkan status lama; bila gagal, broadcast tidak dimulai.
- Pengiriman memakai jeda dan pipeline yang sama dengan grup, mendukung teks/gambar/dokumen.
- `status_delivery` terisi `✅`/`❌` per nomor; kegagalan menulis spreadsheet dilaporkan tanpa mengubah status SQLite dan tanpa kirim ulang.
- `!resume` dan `!abort` bekerja untuk broadcast personal maupun grup.
- Broadcast grup tidak mengalami regresi.
- Seluruh test hijau dan README akurat.

---

## 10. Catatan Keputusan (4 Desember 2026)

- **Gate `clearDelivery`:** broadcast tidak dimulai bila pengosongan status lama gagal. Alasan: `✅` lama tidak boleh disangka hasil broadcast baru.
- **Tanpa batas penerima:** tidak ada batas keras; pratinjau menampilkan jumlah dan estimasi durasi.
- **Tanpa `!bclist`:** isi snapshot hanya dilihat lewat pratinjau `!bcp`; perintah tambahan ditunda.
- **Normalisasi awalan `8…`:** nomor tanpa nol seperti `812…` dianggap seluler Indonesia dan diubah menjadi `62812…`; awalan yang diterima hanya `8…`, `08…`, dan `62…`.
- **Pratinjau lengkap:** seluruh penerima valid ditampilkan dalam satu atau beberapa pesan; konfirmasi hanya pada pesan terakhir.
- **Hasil tidak diketahui:** sel tetap kosong, owner diberi laporan, dan penerima tidak dikirim ulang otomatis.
- **Satu broadcast aktif:** broadcast grup dan personal tidak berjalan bersamaan.
- **Registry terpisah, pipeline sama:** kontak memakai registry dan snapshot sendiri, tetapi `PlanStore`, `runBroadcast`, dan `sendOne` dipakai bersama.
- **Commit hanya atas permintaan owner** (aturan `AGENTS.md`).
- **Urutan dokumen:** `PRD.md` → `DESIGN.md` → `TASKS.md`, satu per satu dengan review owner.
