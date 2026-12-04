# Phase 1 Implementation Tasks

Checklist implementasi **Broadcast ke Personal Chat (`!bcp`)**. Dokumen ini melengkapi [PRD.md](PRD.md) v1.0 dan [DESIGN.md](DESIGN.md) v1.2.

**Status:** Spesifikasi selesai dan disetujui 4 Desember 2026; implementasi belum dimulai.
**Aturan:** Kerjakan berurutan sesuai dependensi. Spesifikasi sudah disetujui — jangan mengubah perilaku yang sudah ditetapkan di PRD/DESIGN tanpa mencatat keputusan baru di kedua dokumen itu lebih dulu.

---

## 0. Alur Eksekusi Fitur (Spec-First)

| Tahap | Isi | Deliverable |
|---|---|---|
| A. Spesifikasi | Perilaku di `PRD.md`, keputusan teknis di `DESIGN.md`, checklist di dokumen ini. Tanpa kode. | Spesifikasi lengkap untuk direview owner. |
| B. Checkpoint | Owner membaca dan menyetujui spesifikasi; keputusan terbuka ditutup. | Persetujuan eksplisit + tanggal di dokumen ini. |
| C. Implementasi | Kode, test, pembaruan README, dan quality gate. | Fitur berfungsi dengan test hijau. |

Status per fitur:

- [x] Broadcast personal — spesifikasi (`PRD.md` + `DESIGN.md`)
- [x] Broadcast personal — disetujui owner (4 Desember 2026)
- [ ] Broadcast personal — implementasi

Aturan: bug fix dan perubahan kecil boleh langsung dikerjakan tanpa tahap spesifikasi, tetapi tetap dicatat di bagian catatan bila mengubah perilaku.

---

## 1. Dokumentasi dan Keputusan

- [x] Tulis `PRD.md` baseline + spesifikasi broadcast personal (commit `0bb9a02`).
- [x] Tulis `DESIGN.md`: arsitektur, ERD Mermaid, kontrak registry/snapshot/perintah, strategi test (commit `40e1127`).
- [x] Ganti diagram System Architecture ke Mermaid (DESIGN v1.1).
- [x] Tetapkan keputusan terbuka: gate `clearDelivery`, tanpa batas penerima, tanpa `!bclist` (DESIGN v1.2, 4 Des 2026).
- [x] Tambahkan aturan commit dan workflow dokumentasi di `AGENTS.md`.
- [ ] Tinjau ulang `TASKS.md` ini oleh owner.

---

## 2. Fondasi Data

### Database

- [ ] Tambahkan `ensureColumn(db, table, column, definition)` di `src/db/schema.js`.
- [ ] Jalankan `ensureColumn` untuk `broadcasts.target_type` (`TEXT NOT NULL DEFAULT 'group'`).
- [ ] Pastikan `initSchema` idempotent pada database lama dan baru.
- [ ] Test: DB lama tanpa kolom → migrasi berjalan; pemanggilan kedua tidak mengubah apa pun; baris lama terbaca `target_type = 'group'`.

### Normalisasi nomor

- [ ] Buat `src/registry/phone.js`: `normalizeNumber(raw)` dan `toJid(normalized)`.
- [ ] Aturan: `08…` → `628…`, `62…` dipertahankan, `620…` → `62…`, hanya digit, panjang total 10–15 digit.
- [ ] Test: berbagai format masuk, huruf/spasi/tanda baca, terlalu pendek/panjang, string kosong, `null`.

### Config

- [ ] Tambahkan `contacts_cache_file` (default `data/contacts-cache.json`) dan `contacts_sheet_name` (default `Personal Broadcast Contacts`) di `src/config.js`.
- [ ] Perbarui `config.example.json`.
- [ ] Pastikan config lama tanpa field baru tetap valid.
- [ ] Test validasi config untuk tipe nilai yang salah.

### Snapshot

- [ ] Buat `src/registry/contacts-snapshot.js`: `read()`, `write()`, `revisionOf(rows)`.
- [ ] Format: `synced_at`, `revision`, `stale`, `rows[]`, `invalid[]`, `stats`.
- [ ] `revision` hanya berubah bila daftar nomor berubah (nama tidak dihitung).
- [ ] `stale: true` saat sync personal gagal; data lama dipertahankan untuk diagnosa.
- [ ] Test: file absen/rusak, revisi berubah saat nomor berubah, revisi tetap saat hanya nama berubah, `stale` tersimpan.

### PlanStore

- [ ] Perluas `create()` dengan `type`, `recipients`, `revision`, `chatJid` tanpa merusak plan grup.
- [ ] Tambahkan `invalidateByType('contact', reason)` yang hanya membatalkan plan kontak berstatus `pending`.
- [ ] Test: plan grup tidak tersentuh; plan kontak `cancelled` menyimpan alasan; `getByPlanMessageId` tetap bekerja.

---

## 3. Registry Kontak

### Interface dan factory

- [ ] Buat `src/registry/contacts-interface.js` (`readContacts`, `clearDelivery`, `writeDelivery`).
- [ ] Tambahkan `createContactsRegistry(config)` di `src/registry/index.js` dengan backend `excel`/`sheets`.

### Excel

- [ ] Buat `src/registry/contacts-excel.js`.
- [ ] Baca worksheet `contacts_sheet_name` berdasarkan nama header, bukan posisi.
- [ ] Worksheet tidak ada → `readContacts()` mengembalikan penanda `missingSheet`; bot tidak membuat worksheet.
- [ ] `clearDelivery`/`writeDelivery` hanya mengubah sel `status_delivery` pada baris yang nomornya cocok (setelah normalisasi).
- [ ] Kolom tambahan milik owner tidak boleh hilang atau tertimpa.
- [ ] File terkunci (`EBUSY`) → error yang jelas, bukan crash.
- [ ] Test: header acak urutan, kolom tambahan, baris tanpa nomor, nomor tidak valid, write-back mempertahankan kolom lain, file terkunci.

### Google Sheets

- [ ] Buat `src/registry/contacts-sheets.js` memakai pola `_post()` dan timeout 30 detik.
- [ ] Action `getContacts` → `{ ok, rows }`; sheet tidak ada → `{ ok: false, error }`.
- [ ] Action `updateDelivery` → menulis status berdasarkan nomor, mengembalikan `{ ok, updated, missing }`.
- [ ] Action `clearDelivery` → nilai status string kosong.
- [ ] Test dengan `fetch` mock: sukses, `ok: false`, timeout, JSON tidak valid, `missing` number.

### Apps Script (butuh konfirmasi)

- [ ] **Minta konfirmasi owner sebelum mengubah `src/registry/sheets-appsscript.gs`.**
- [ ] Tambahkan `getContacts`, `updateDelivery`, `clearDelivery` tanpa merusak `sync`/`migrate`.
- [ ] Pertahankan perilaku preservasi kolom tambahan milik owner.
- [ ] Perbarui README bagian "Migrasi Excel -> Google Sheets": tab personal, kolom, dan action baru.
- [ ] Ingatkan owner untuk **redeploy** Apps Script (Manage deployments → New version), bukan sekadar Save.

---

## 4. Integrasi `!sync`

- [ ] Buat `syncContacts` (baca → normalisasi → dedupe → invalid → revisi → snapshot).
- [ ] Duplikat: baris pertama dipakai, nama pertama yang tidak kosong dipilih.
- [ ] `handleSync` menjalankan tahap grup dan personal secara independen.
- [ ] Kegagalan salah satu tahap tidak menggagalkan tahap lain.
- [ ] Sync personal gagal → snapshot `stale: true`, `!bcp` ditolak, laporan menyebutkan alasannya.
- [ ] Sync personal berhasil dan revisi berubah → seluruh plan kontak `pending` dibatalkan.
- [ ] Laporan gabungan: baris grup dan baris personal terpisah, termasuk jumlah duplikat dan nomor tidak valid.
- [ ] Test: grup sukses + personal gagal; grup gagal + personal sukses; keduanya gagal; revisi berubah membatalkan plan; revisi sama tidak membatalkan.

---

## 5. Perintah `!bcp`

- [ ] Daftarkan `!bcp` di `src/commands/parser.js`.
- [ ] Buat `src/commands/bcp.js` (`handleBcp`).
- [ ] Tolak dari grup (`remoteJid` berakhiran `@g.us`).
- [ ] Wajib reply pesan konten (`getQuotedMsg`).
- [ ] Tolak bila snapshot tidak ada, `stale`, atau kosong.
- [ ] Buat plan `type: 'contact'` + `planMessageId` dari pesan pratinjau.
- [ ] Format pratinjau: jumlah penerima, waktu sync, jumlah duplikat/nomor invalid, estimasi durasi, daftar dipotong 20 baris + `… dan N lainnya`.
- [ ] Daftarkan `!bcp` di `!help`.
- [ ] Test: dari grup, tanpa snapshot, snapshot stale, daftar kosong, tanpa reply, sukses membuat plan, pemotongan daftar panjang.

---

## 6. Konfirmasi, Pengiriman, Status

### Engine

- [ ] Tambahkan opsi `onItemDone({ item, ok, error })` di `runBroadcast`, dipanggil setelah update SQLite dan sebelum `onProgress`.
- [ ] Bungkus `onProgress` dengan try/catch agar kegagalan membalas progres tidak menggagalkan broadcast.
- [ ] Test regresi: perilaku broadcast grup identik tanpa `onItemDone`.

### Delivery status writer

- [ ] Buat `src/registry/delivery-status.js` (`writeDeliveryStatus`) yang menulis `✅`/`❌` dan tidak melempar error.
- [ ] Kumpulkan kegagalan write-back untuk ringkasan akhir.
- [ ] Hanya aktif untuk `target_type === 'contact'`.
- [ ] Test: sukses, gagal (file terkunci), `missing`, status SQLite tidak berubah saat write-back gagal.

### `handleYes` personal

- [ ] Cabang `plan.type === 'contact'` di `src/commands/confirm.js`.
- [ ] Validasi chat konfirmasi sama dengan `plan.chatJid`.
- [ ] Validasi `plan.revision === snapshot.revision` dan `stale === false`.
- [ ] Tolak bila ada broadcast `in_progress` apa pun.
- [ ] `clearDelivery` untuk seluruh nomor yang disetujui; **jika gagal, jangan mulai broadcast**.
- [ ] INSERT `broadcasts` (`target_type = 'contact'`, `tag = ''`) + `broadcast_items` (`group_id = jid`, `group_name = name || number`) dalam satu transaksi.
- [ ] Unduh media memakai jalur existing; kegagalan unduh membatalkan plan seperti grup.
- [ ] Ringkasan akhir menyertakan peringatan write-back bila ada.
- [ ] Test: chat salah, revisi berubah, clearDelivery gagal (tidak ada broadcast baru), sukses, dua broadcast personal bersamaan ditolak.

### Resume dan abort

- [ ] `handleResume`/`handleAbort` mengenali `target_type` dan menyebut jenis broadcast di pesan.
- [ ] `!resume` hanya memproses item `pending`; tidak membaca snapshot/sync baru.
- [ ] `!abort` menandai item `pending` menjadi `skipped` dan tidak mengklaim pesan yang sedang dikirim dibatalkan.
- [ ] `notifyInterrupted` menyebut jenis broadcast dan jumlah belum diproses.
- [ ] Test: resume personal melanjutkan sisa item, abort personal menyisakan item `skipped`, resume tidak mengulang item `failed`.

### Pengiriman

- [ ] Pastikan `sendOne` tidak berubah dan menerima JID dari `broadcast_items.group_id`.
- [ ] Verifikasi format JID (`@s.whatsapp.net`) terhadap versi Baileys yang terpasang.
- [ ] Uji kirim manual ke satu nomor uji (termasuk akun yang memakai LID) sebelum rilis.

---

## 7. Pengujian Manual

- [ ] Siapkan tab `Personal Broadcast Contacts` dengan kolom benar dan beberapa nomor uji.
- [ ] `!sync` menampilkan laporan grup + personal.
- [ ] `!bcp` dari chat pribadi menampilkan pratinjau yang benar.
- [ ] `!bcp` dari grup ditolak.
- [ ] `!yes` mengirim berurutan dengan jeda, status `✅` muncul di spreadsheet.
- [ ] Nomor gagal ditandai `❌`; ringkasan menyebut jumlah gagal.
- [ ] Edit tab lalu `!sync` → pratinjau lama tidak bisa dikonfirmasi.
- [ ] Hapus satu baris setelah pratinjau → status untuk nomor lain tetap ditulis ke baris yang benar.
- [ ] Kunci file Excel / putus akses Sheets saat pengiriman → peringatan write-back muncul, status SQLite tetap benar, tidak ada kirim ulang.
- [ ] Matikan bot di tengah broadcast → start ulang → notifikasi → `!resume` melanjutkan sisa item.
- [ ] `!abort` menghentikan pengiriman berikutnya dan menandai sisa item.
- [ ] Broadcast grup lama tetap berjalan normal (regresi).

---

## 8. Quality Gates

- [ ] `bun test` (atau `npm test`) hijau, termasuk seluruh test lama.
- [ ] Tidak ada nomor telepon nyata atau secret di test, log, atau commit.
- [ ] README diperbarui: perintah `!bcp`, tab dan kolom personal, `status_delivery`, config baru.
- [ ] `config.example.json` dan dokumentasi konfigurasi selaras.
- [ ] Smoke test pada backend `excel` dan `sheets`.
- [ ] Review akhir diff: tidak ada perubahan tak sengaja pada alur grup.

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
- **Registry terpisah, pipeline sama:** kontak memakai registry dan snapshot sendiri, tetapi `PlanStore`, `runBroadcast`, dan `sendOne` dipakai bersama.
- **Commit hanya atas permintaan owner** (aturan `AGENTS.md`).
- **Urutan dokumen:** `PRD.md` → `DESIGN.md` → `TASKS.md`, satu per satu dengan review owner.
