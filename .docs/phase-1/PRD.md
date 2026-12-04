# Product Requirements Document (PRD)
## WA Broadcast Bot — Phase 1

**Version:** 1.2
**Last Updated:** 4 Desember 2026
**Status:** Draft

### Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0 | 3 Des 2026 | Draft awal. Baseline fitur yang sudah berjalan (broadcast grup, sync registry, resume/abort, backend Excel/Sheets) dan spesifikasi fitur baru **Broadcast ke Personal Chat** (`!bcp`) |
| 1.1 | 4 Des 2026 | Normalisasi nomor menerima awalan `8…` (tanpa nol) selain `08…`, `+628…`, dan `628…` |
| 1.2 | 4 Des 2026 | Pratinjau menampilkan seluruh penerima (dipecah beberapa pesan, konfirmasi di pesan terakhir), batas chat pribadi diperketat, hasil tidak diketahui tetap kosong, dan broadcast grup/personal tidak boleh bersamaan |

> **Catatan ruang lingkup dokumen:** Dokumen ini fokus pada **kebutuhan produk dan keputusan perilaku**. Keputusan teknis (skema data, alur kode, ERD) berada di `DESIGN.md`; urutan pengerjaan dan checklist berada di `TASKS.md`. Baseline di bawah ini mendokumentasikan perilaku bot yang **sudah berjalan**, bukan usulan baru.

---

## Problem Statement

Bot WhatsApp ini dipakai untuk mengirim satu pesan yang sama ke banyak tujuan sekaligus tanpa harus menyalin-tempel manual ke tiap chat.

Pemakaian grup sudah tertangani: daftar grup ditarik lewat `!sync`, admin memberi tag manual di spreadsheet/Excel, lalu broadcast dijalankan per tag.

Yang belum tertangani adalah kebutuhan mengirim pesan yang sama ke **nomor personal** (bukan grup): relasi, alumni, panitia, atau daftar kontak lain yang tidak punya grup WhatsApp. Saat ini pengiriman ke nomor personal dilakukan manual satu per satu, sehingga:

1. Menyita waktu karena tiap chat harus dibuka dan dikirim ulang.
2. Tidak ada catatan terpusat nomor mana yang gagal menerima.
3. Rawan terlewat karena daftar nomor tidak punya mekanisme pengingat status.

---

## Target User

**Primary User: Owner / Admin Broadcast**

- Satu orang yang memegang akun WhatsApp pribadi dan akun WhatsApp broadcast.
- Terbiasa dengan spreadsheet (Google Sheets / Excel) untuk mengelola daftar tujuan.
- Menjalankan bot di komputer sendiri dan memberi perintah lewat chat WhatsApp.
- Butuh alur yang cepat, aman (tidak salah kirim ke grup), dan mudah diaudit.

---

## Current Workaround

**Baseline yang sudah berjalan:**

- **Broadcast grup:** reply pesan konten dengan `!broadcast !<tag>` → bot membalas rencana berisi daftar grup → `!yes` untuk mulai → bot mengirim dengan jeda acak 30–90 detik sambil melaporkan progres `[n/total] ✓/✗ Nama Grup` → ringkasan akhir.
- **Konten:** teks, gambar + caption, atau dokumen PDF.
- **Daftar grup:** ditarik lewat `!sync` ke `data/groups.xlsx` atau Google Sheets (via Apps Script). Tag diisi manual, multi-tag dipisah koma, status `active`/`inactive` dipertahankan dari roster WhatsApp.
- **Ketahanan:** broadcast yang terputus (crash / Ctrl+C) bisa dilanjutkan dengan `!resume` atau dibatalkan dengan `!abort`; bot memberi notifikasi broadcast tertunda saat start.
- **Batas akses:** hanya `owner_number` (atau akun broadcast sendiri lewat self-chat) yang bisa memberi perintah.

**Pain point yang tersisa:** semua pengiriman ke nomor personal masih manual, tanpa daftar terpusat, tanpa jeda otomatis, dan tanpa catatan status per nomor.

---

## Proposed Solution

Menambahkan **Broadcast ke Personal Chat** yang mengikuti pola broadcast grup:

1. Daftar nomor personal disimpan di tab **`Personal Broadcast Contacts`** pada spreadsheet/Excel yang sama dengan daftar grup.
2. `!sync` memperbarui daftar grup **dan** daftar personal, dengan hasil terpisah.
3. Owner memperbarui tab personal di spreadsheet, menjalankan `!sync`, lalu reply pesan konten dengan `!bcp` untuk melihat pratinjau penerima.
4. `!yes` mengirim ke seluruh daftar yang dipratinjau dengan jeda yang sama seperti broadcast grup, dan mencatat status pengiriman per nomor ke SQLite serta ke kolom `status_delivery` di tab personal.

**Key value:**
- Satu perintah untuk mengirim ke seluruh daftar nomor personal.
- Status berhasil/gagal terlihat langsung di spreadsheet tanpa membuka log.
- Daftar penerima tetap dipegang owner dan selalu bisa diperbarui.

---

## Core Features (MVP)

### A. Baseline — sudah berjalan

Fitur berikut **sudah diimplementasikan** sebelum dokumen ini dibuat. Perilakunya dianggap benar sampai ada keputusan perubahan tertulis.

#### A1. Broadcast grup per tag

- Perintah: reply pesan konten dengan `!broadcast !<tag>`.
- Bot membalas **rencana** berisi jumlah grup dan daftar nama grup, plus estimasi waktu berdasarkan jeda.
- `!yes` (reply pesan rencana) memulai pengiriman; `!cancel` membatalkan.
- Jeda acak antar grup mengikuti `delay_min_sec` dan `delay_max_sec` (default 30–90 detik), tanpa jeda sebelum penerima pertama.
- Progres per grup dilaporkan ke chat owner; ringkasan akhir berisi jumlah terkirim dan gagal.
- Jenis konten: teks, gambar + caption, dokumen.

#### A2. Sync dan registry grup

- `!sync` menarik seluruh grup dari WhatsApp dan menulisnya ke registry aktif (Excel atau Google Sheets).
- Registry menyimpan `group_id`, `group_name`, `tag`, `status`, `member_count`, `last_synced`.
- Tag diisi manual; multi-tag dipisah koma. Grup yang sudah tidak diikuti ditandai `inactive` dan tidak ikut broadcast, tag lama tetap dipertahankan.
- `!grouptags` menampilkan daftar tag dan jumlah grup per tag.

#### A3. Ketahanan broadcast

- Setiap broadcast dan tiap penerima dicatat di SQLite (`broadcasts`, `broadcast_items`).
- Broadcast yang tertunda terdeteksi saat bot start dan diberitahukan ke owner.
- `!resume` melanjutkan penerima yang belum diproses; `!abort` menandai sisa penerima sebagai `skipped`.

#### A4. Migrasi dan bantuan

- `!migrate` memindahkan tag dari Excel lama ke Google Sheets.
- `!help` menampilkan bantuan perintah.
- Hanya `owner_number` dan akun broadcast sendiri (self-chat) yang dapat memberi perintah.

---

### B. Fitur baru — Broadcast ke Personal Chat (belum diimplementasikan)

#### B1. Daftar penerima personal

**Lokasi:** tab `Personal Broadcast Contacts` di file registry yang sama dengan daftar grup (Google Sheets atau `groups.xlsx`).

**Kolom:**

| Kolom | Diisi oleh | Keterangan |
|-------|-----------|------------|
| `contact_number` | Owner | Wajib. Nomor WhatsApp penerima |
| `contact_name` | Owner | Opsional. Nama untuk ditampilkan di pratinjau dan laporan |
| `status_delivery` | Bot | Kosong = belum dicoba; `✅` = bot berhasil mengirim; `❌` = percobaan kirim gagal |

**Aturan data:**

- Tidak ada kolom tag, status aktif, atau tanggal. Daftar adalah daftar penerima: menghapus baris berarti menghapus penerima.
- Nomor `08…`, `8…`, `+628…`, dan `628…` dianggap nomor yang sama; bot menormalkan awalan `08…`/`8…` menjadi `628…` sebelum mengirim.
- Nomor ganda dalam satu daftar hanya dikirimi satu kali.
- Baris kosong dilewati. Jumlah nomor dengan format tidak valid ditampilkan di pratinjau; nomor tersebut **tidak** ikut dikirim tanpa membatalkan sisa daftar.
- Nama kosong ditampilkan sebagai nomor apa adanya.

#### B2. Sync daftar personal

- `!sync` memperbarui daftar grup dan daftar personal dalam satu perintah, dengan laporan hasil terpisah (jumlah grup: ditambah/diperbarui/nonaktif; jumlah kontak: dimuat/dilewati).
- Jika tab personal belum ada, tidak bisa dibaca, atau apps script gagal: sinkronisasi grup tetap berjalan, tetapi **`!bcp` ditolak** sampai sinkronisasi personal berhasil. Bot tidak boleh memakai daftar personal lama secara diam-diam.
- Hasil `!sync` menyimpan **snapshot** daftar personal beserta waktu sync terakhir.

#### B3. Membuat rencana broadcast personal

- Perintah: reply pesan konten dengan `!bcp`, **hanya dari chat pribadi yang benar**: self-chat akun broadcast atau DM antara owner dan akun broadcast. Dari grup maupun DM dengan nomor lain, perintah ditolak (mencegah daftar nomor tampil di chat yang salah).
- Pratinjau berisi: jumlah penerima valid, jumlah duplikat yang digabung, jumlah nomor tidak valid, waktu sync terakhir, dan **seluruh** penerima valid (nomor + nama bila ada).
- Jika daftar melebihi batas karakter satu pesan WhatsApp, pratinjau dipecah menjadi beberapa pesan bernomor urut. Tidak ada nomor yang dipotong atau diringkas; pembagian hanya mengikuti batas panjang pesan.
- Jika salah satu bagian pratinjau gagal dikirim, rencana tidak dibuat dan owner diminta mengulang `!bcp`.
- Pratinjau ditolak bila daftar personal belum pernah disinkronkan atau kosong.
- `!yes` harus membalas **pesan pratinjau terakhir**; membalas bagian sebelumnya ditolak dengan arahan ke pesan terakhir. `!cancel` membatalkan.

#### B4. Penguncian daftar

- Rencana `!bcp` memakai daftar hasil `!sync` terakhir, bukan membaca ulang spreadsheet.
- Perubahan di spreadsheet baru berlaku setelah `!sync` berikutnya.
- Jika `!sync` mengubah daftar personal saat ada pratinjau `!bcp` yang belum dikonfirmasi, pratinjau itu dibatalkan dan owner harus membuat `!bcp` baru.
- Setelah `!yes`, daftar penerima untuk broadcast itu dikunci. `!resume` melanjutkan daftar yang sama, bukan daftar hasil sync baru.
- Satu daftar hasil `!sync` boleh dipakai untuk beberapa broadcast selama daftar tidak berubah; tiap broadcast tetap butuh `!yes` sendiri.

#### B5. Pengiriman dan status

- Konten (teks / gambar / dokumen), jeda acak, format progres `[n/total]`, `!resume`, dan `!abort` mengikuti broadcast grup.
- Saat `!yes`, status lama pada daftar yang disetujui dikosongkan sebelum pengiriman dimulai.
- Status per nomor:
  - `✅` — bot berhasil mengirim pesan. **Bukan bukti pesan sudah sampai atau dibaca.**
  - `❌` — percobaan kirim gagal.
  - Kosong — belum dicoba, termasuk penerima yang tidak sempat diproses karena broadcast dibatalkan, atau nomor yang hasil kirimnya tidak diketahui.
- Jika hasil kirim tidak diketahui (mis. bot mati tepat setelah percobaan kirim), sel `status_delivery` dibiarkan kosong, nomor itu dilaporkan di ringkasan sebagai *hasil tidak diketahui*, dan `!resume` **tidak** mengirim ulang nomor itu secara otomatis.
- Status dicatat di SQLite dan ditulis kembali ke kolom `status_delivery` di tab personal berdasarkan **nomor** (bukan posisi baris).
- Pembaruan status di spreadsheet dilakukan tanpa mengirim ulang pesan. Jika pembaruan gagal (nomor sudah dihapus, file Excel terkunci, sheets tidak dapat diakses), bot memberi peringatan dan menyebutkan bahwa hasil di spreadsheet tidak lengkap. Kegagalan pembaruan status tidak mengubah status kirim di SQLite.
- `!resume` hanya memproses penerima yang belum dicoba; penerima `❌` dan penerima dengan hasil tidak diketahui tidak dicoba ulang otomatis.
- `!abort` menghentikan pengiriman penerima berikutnya; pesan yang sedang dikirim tidak dapat ditarik. Penerima yang belum diproses tetap kosong di spreadsheet.
- Broadcast grup dan personal tidak boleh berjalan bersamaan. Jika salah satu masih berjalan atau tertunda, owner harus menyelesaikannya dengan `!resume` atau membatalkannya dengan `!abort` sebelum memulai jenis lain.
- Untuk mencoba ulang penerima `❌`: sisakan nomor itu di tab personal, jalankan `!sync`, lalu buat `!bcp` baru.

#### B6. Bantuan

- `!help` menyebutkan `!bcp` beserta aturan singkatnya (chat pribadi, `!sync` dulu, status `status_delivery`).

---

## Out of Scope (Fase Selanjutnya)

Fitur berikut **TIDAK** termasuk Phase 1:

1. **Jadwal otomatis** — broadcast pada waktu tertentu tanpa konfirmasi manual.
2. **Sync otomatis daftar kontak WhatsApp** — menarik seluruh kontak dari akun WhatsApp. Baileys tidak menyediakan daftar kontak lengkap; kontak hanya bisa dibaca dari contact store/riwayat chat, dan nomor bisa tersamar sebagai LID.
3. **Personalisasi pesan** — placeholder seperti `{nama}` per penerima.
4. **Retry otomatis** untuk nomor `❌`.
5. **Blacklist / opt-out** — daftar nomor yang tidak boleh dihubungi.
6. **Multi-akun / multi-owner** — lebih dari satu akun broadcast atau beberapa admin dengan hak berbeda.
7. **Dashboard web / laporan analitik** — ringkasan historis, grafik, ekspor laporan.
8. **Template pesan** yang disimpan di bot.
9. **Approval flow & audit trail** perubahan daftar.

---

## Constraints

### Naming Conventions

**Kode (English):** nama file, fungsi, kelas, kolom database, route/log tetap Bahasa Inggris — mis. `ContactRegistry`, `loadContacts()`, `contact_number`, `status_delivery`, `target_type`.

**Teks yang dilihat owner (Bahasa Indonesia):** pesan bot, judul pratinjau, pesan error, dan bantuan.

**Header spreadsheet:** Bahasa Inggris mengikuti pola registry existing (`contact_number`, `contact_name`, `status_delivery`) dan nama tab `Personal Broadcast Contacts`.

### Technical Constraints

- **Runtime:** Node.js 18+; package manager Bun (script `start` dan `test` memakai Node/Bun test runner sesuai `package.json`).
- **WhatsApp:** Baileys (WhatsApp Multi-Device), tanpa browser/Chrome. Session di `auth_info_baileys/`.
- **Penyimpanan:** SQLite (`better-sqlite3`) untuk broadcast dan status; spreadsheet/Excel untuk daftar penerima.
- **Registry:** dua backend wajib didukung — `excel` dan `sheets` — dipilih lewat `registry_backend`.
- **Google Sheets:** memakai Apps Script Web App sebagai perantara. Menambah dukungan daftar personal **membutuhkan perubahan `src/registry/sheets-appsscript.gs`** (action baru + cache file baru). Sesuai `AGENTS.md`, perubahan itu harus dikonfirmasi owner lebih dulu, README bagian migrasi diperbarui, dan owner diingatkan untuk **redeploy** Apps Script (bukan sekadar Save).
- **Tanpa API pihak ketiga** selain Apps Script milik owner.

### Business Constraints

- **Satu owner** — hanya `owner_number` dan self-chat akun broadcast yang dapat memberi perintah.
- **Konfirmasi manual** — semua broadcast harus melewati pratinjau dan `!yes`.
- **Jeda wajib** — pengiriman personal memakai jeda acak yang sama dengan grup (default 30–90 detik, diatur `delay_min_sec`/`delay_max_sec`).
- **Persetujuan penerima** — owner bertanggung jawab memastikan nomor dalam daftar memang boleh dihubungi; bot tidak memiliki mekanisme opt-out di Phase 1.
- **Daftar dipegang owner** — bot tidak pernah mengubah daftar nomor; bot hanya menulis kolom `status_delivery`.

### Data Constraints

- **Skala realistis:** puluhan sampai beberapa ratus nomor per broadcast personal.
- **Ukuran daftar:** tidak ada batas keras di Phase 1; daftar besar akan memakan waktu lama karena jeda wajib. Pratinjau menampilkan jumlah dan estimasi waktu.
- **Status disimpan per nomor:** nomor yang sama di beberapa baris dianggap satu penerima.

### UX Constraints

- **Berbasis WhatsApp chat** — semua interaksi lewat perintah teks dan reply, tanpa UI terpisah.
- **Bahasa Indonesia** untuk semua teks yang dilihat owner.
- **Aman dari salah kirim** — `!bcp` hanya di chat pribadi; pratinjau selalu tampil sebelum pengiriman.

---

## Success Metrics (Phase 1)

1. **Waktu penyiapan:** broadcast ke daftar personal dapat dimulai < 5 menit setelah daftar diperbarui (sync → pratinjau → konfirmasi).
2. **Akurasi daftar:** nomor duplikat dijadwalkan sekali dalam satu broadcast; nomor tidak valid tidak dikirimi. Hasil yang tidak pasti tidak dicoba ulang otomatis.
3. **Visibilitas status:** owner dapat melihat nomor mana yang gagal tanpa membuka log, langsung dari kolom `status_delivery`.
4. **Ketahanan:** broadcast yang terputus dapat dilanjutkan untuk penerima yang belum dicoba, tanpa mengulang penerima yang sudah dikirim atau hasilnya tidak diketahui.
5. **Tidak ada regresi:** seluruh perilaku baseline (broadcast grup, sync, resume/abort) tetap berjalan dan test-nya tetap hijau.

---

## Assumptions

1. Owner memakai Google Sheets sebagai registry utama; Excel tetap didukung untuk pemakaian lokal.
2. Format nomor di tab personal tidak konsisten (`08…`, `8…`, `+62…`, `62…`), sehingga normalisasi otomatis diperlukan.
3. Owner memperbarui tab personal sebelum `!sync`, bukan di tengah broadcast.
4. Spreadsheet tidak diubah struktur kolomnya (nama kolom dan posisi) di tengah alur.
5. Owner menjalankan bot di komputer yang menyala selama broadcast berlangsung; jika mati, `!resume` dipakai.
6. Nomor personal yang dikirimi adalah kontak yang memang dikenal owner (bukan daftar hasil scraping).

---

## Dependencies

1. **Akses WhatsApp Multi-Device** — akun broadcast tertaut dan session valid.
2. **Google Sheets + Apps Script** — Web App ter-deploy dengan secret; perubahan `.gs` butuh redeploy oleh owner.
3. **File registry** — `data/groups.xlsx` (mode excel) atau spreadsheet aktif (mode sheets) dengan tab `Groups`.
4. **SQLite** — file `db_path` dapat ditulis.
5. **Test suite** — `bun run test` (atau `npm test`) hijau sebelum rilis.

---

## Timeline Estimate

Estimasi kasar, menyesuaikan ketersediaan developer:

- **Langkah 1:** finalisasi `PRD.md` (review owner).
- **Langkah 2:** `DESIGN.md` — ERD Mermaid, kontrak registry kontak, alur `!sync`/`!bcp`, strategi test.
- **Langkah 3:** `TASKS.md` — checklist implementasi dan aturan workflow di `AGENTS.md`.
- **Langkah 4:** implementasi — registry kontak (Excel + Sheets + Apps Script), command `!bcp`, integrasi pipeline broadcast, status ke spreadsheet, test.

---

## Appendix

### Glosarium

- **Broadcast grup:** pengiriman satu konten ke semua grup ber-tag tertentu.
- **Broadcast personal (`!bcp`):** pengiriman satu konten ke seluruh nomor di tab `Personal Broadcast Contacts`.
- **Registry:** tempat daftar tujuan disimpan — `data/groups.xlsx` atau Google Sheets.
- **Snapshot daftar:** hasil `!sync` yang disimpan bot dan dipakai sebagai sumber penerima sampai sync berikutnya.
- **Rencana / plan:** pesan pratinjau yang dibuat `!bcp` dan menunggu `!yes` atau `!cancel`.
- **JID:** alamat tujuan WhatsApp, mis. `628123456789@s.whatsapp.net` untuk personal dan `…@g.us` untuk grup.
- **LID:** format nomor tersamar yang dipakai WhatsApp versi baru untuk sebagian chat; bukan nomor telepon.
- **`status_delivery`:** kolom spreadsheet berisi `✅` (bot berhasil mengirim), `❌` (gagal), atau kosong (belum dicoba).
- **Baseline:** fitur yang sudah berjalan sebelum dokumen ini dan tidak diusulkan ulang.

### Referensi

- `README.md` — panduan setup, perintah, dan migrasi Excel → Google Sheets.
- `src/` — implementasi bot (registry, broadcast, commands).
- `AGENTS.md` — aturan project, termasuk kewajiban konfirmasi sebelum mengubah `sheets-appsscript.gs`.
- `D:\works\duc-super-dashboard\.docs\phase-1\` — acuan format dokumen (PRD, DESIGN, TASKS).
