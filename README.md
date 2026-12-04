# WA Broadcast Bot

Bot WhatsApp untuk mengirim broadcast pesan ke **grup** (berdasarkan tag) maupun ke **daftar nomor personal**. Berjalan di komputer Anda menggunakan akun WhatsApp Anda sendiri, via protokol WhatsApp Multi-Device (Baileys) — **tanpa browser/Chrome**.

## Prasyarat

- Node.js versi 18 atau lebih baru (runtime bot)
- [Bun](https://bun.sh) versi 1.1+ (package manager) — `better-sqlite3` memakai prebuilt binary; python3/make/g++ hanya diperlukan sebagai fallback bila prebuilt tidak tersedia untuk versi Node Anda
- WhatsApp aktif di ponsel Anda (untuk scan QR pertama kali)
- Windows / macOS / Linux

## Setup Awal

1. Install dependency:
   ```
   bun install
   ```
2. Salin config template:
   ```
   copy config.example.json config.json
   ```
   (di macOS/Linux: `cp config.example.json config.json`)
3. Edit `config.json`:
   - `owner_number`: nomor WhatsApp Anda dengan suffix `@c.us`, contoh `628123456789@c.us` (kode negara, tanpa tanda + atau spasi).
   - Field lain biarkan default.
4. Jalankan bot:
   ```
   bun run start
   ```
5. QR code akan muncul di terminal. Buka WhatsApp di ponsel → Menu → Perangkat Tertaut → Tautkan perangkat → scan QR. Session tersimpan di folder `auth_info_baileys/`.
6. Setelah muncul `WhatsApp terhubung. Bot siap menerima perintah.`, kirim `!sync` dari WhatsApp Anda (ke akun sendiri / chat apa pun). Bot akan membuat file `data/groups.xlsx` berisi semua grup Anda.

Selama berjalan normal, terminal hanya menampilkan beberapa baris status. Jika ada yang gagal, detailnya ditulis ke `bot.err.log` (lihat [Troubleshooting](#troubleshooting)).

### Referensi `config.json`

| Field | Wajib | Keterangan |
|---|---|---|
| `owner_number` | ya | Nomor yang boleh memberi perintah, format `628xxx@c.us` |
| `registry_backend` | ya | `"excel"` (file lokal) atau `"sheets"` (Google Sheets) |
| `groups_file` | ya untuk `excel` | Path file Excel data grup; tab kontak personal juga di file ini |
| `delay_min_sec`, `delay_max_sec` | ya | Jeda acak antar penerima, dalam detik |
| `db_path` | ya | Lokasi database SQLite riwayat broadcast |
| `media_dir` | ya | Folder cache media yang diunduh dari pesan konten |
| `sheets_webapp_url`, `sheets_secret` | ya untuk `sheets` | URL Web App dan secret Apps Script |
| `groups_cache_file` | ya untuk `sheets` | Cache grup lokal agar `!broadcast` jalan tanpa internet |
| `contacts_cache_file` | tidak | Default `data/contacts-cache.json`; cache daftar kontak personal |
| `contacts_sheet_name` | tidak | Default `Personal Broadcast Contacts`; nama tab kontak |

`config.json` lama tetap valid tanpa field kontak — default dipakai otomatis.

## Menjalankan Bot

- Start: `bun run start`
- Stop aman: tekan `Ctrl+C`. Jika sedang broadcast, gunakan `!abort` setelah restart agar tidak melanjutkan, atau biarkan `!resume` untuk melanjutkan.
- Session tersimpan di `auth_info_baileys/` — Anda tidak perlu scan QR ulang kecuali session kedaluwarsa.

## Pola 2 Akun (Pribadi + Broadcast)

Bot cocok untuk pemakaian 2 nomor WhatsApp:

- **Akun Broadcast** = nomor yang ditautkan ke bot (tempat Anda scan QR). Semua broadcast keluar dari akun ini.
- **Akun Pribadi** = nomor Anda sehari-hari. Diisi sebagai `owner_number` di `config.json`. Dari akun ini Anda bisa memicu perintah dengan cara chat ke nomor Akun Broadcast.

Setup:
1. Scan QR dengan **Akun Broadcast** (WA #2) — bot berjalan di akun ini.
2. Isi `owner_number` di `config.json` dengan nomor **Akun Pribadi** (WA #1), format `628xxx@c.us`.
3. Dari WA #1, buka chat dengan nomor WA #2, lalu kirim perintah (`!help`, `!sync`, `!broadcast !tag`, dst) di chat itu. Bot membalas di chat yang sama.

Cara trigger (salah satu, keduanya didukung):
- Dari **WA #1**: chat ke WA #2, kirim perintah. Bot balas ke chat WA #1↔WA #2.
- Dari **WA #2** (self-chat "Pesan ke diri sendiri"): kirim perintah. Bot balas di self-chat WA #2.

Catatan: WhatsApp versi baru menyamarkan chat antar-akun dan self-chat dengan Linked ID (`@lid`), bukan nomor `@c.us`. Bot sudah menangani ini: pengenal `@lid` dipetakan ke nomor asli lewat file sesi, sehingga perintah owner tetap dikenali dan `!bcp` tetap hanya menerima chat pribadi yang benar.

## Berinteraksi dengan Bot

Hanya nomor `owner_number` di config (atau Akun Broadcast sendiri via self-chat) yang bisa memberi perintah. Pesan perintah dari nomor lain diabaikan.

### Daftar Perintah

| Perintah | Bentuk | Fungsi |
|---|---|---|
| `!sync` | pesan biasa | Tarik semua grup **dan** daftar kontak personal terbaru |
| `!broadcast !<tag>` | reply pesan konten | Buat rencana broadcast ke grup ber-tag `<tag>` |
| `!bcp` | reply pesan konten, dari chat pribadi | Buat rencana broadcast ke daftar kontak personal |
| `!yes` | reply pesan rencana | Konfirmasi & mulai kirim |
| `!cancel` | reply pesan rencana | Batalkan rencana |
| `!resume` | pesan biasa | Lanjutkan broadcast tertunda |
| `!abort` | pesan biasa | Batalkan broadcast tertunda |
| `!grouptags` | pesan biasa | Lihat daftar tag & jumlah grup per tag |
| `!help` | pesan biasa | Tampilkan bantuan |

### Alur Broadcast Lengkap

1. Kirim pesan konten (teks / gambar + caption / dokumen PDF) di chat mana pun dari akun Anda.
2. Reply (balas) pesan tersebut dengan perintah:
   ```
   !broadcast !ai
   ```
   (ganti `ai` dengan tag yang Anda inginkan)
3. Bot membalas rencana:
   ```
   Rencana broadcast tag "ai" — 15 grup:
   1. Komunitas AI Indonesia
   2. Webinar ML Pemula
   ...
   Reply !yes untuk kirim, !cancel untuk batal.
   ```
4. Cek daftar grup, lalu reply pesan rencana dengan `!yes`.
5. Bot mulai mengirim ke tiap grup dengan jeda acak 30-90 detik antar grup. Setiap grup sukses/gagal, bot membalas progress:
   ```
   [1/15] ✓ Komunitas AI Indonesia
   [2/15] ✗ Grup Lama — timeout
   ```
6. Setelah selesai, bot membalas ringkasan:
   ```
   Selesai: 13 terkirim, 2 gagal.
   ```

### Broadcast ke Personal (`!bcp`)

Berbeda dari `!broadcast` yang memakai tag grup, `!bcp` mengirim ke daftar nomor di tab kontak personal.

**Sekali saja — siapkan tab kontak:**

- Backend `excel`: buka `data/groups.xlsx`, tambahkan worksheet bernama `Personal Broadcast Contacts`. Worksheet **tidak dibuat otomatis**; bot hanya membaca dan mengisi kolom status. Jika file belum ada, jalankan `!sync` sekali dulu.
- Backend `sheets`: tambahkan tab bernama sama di spreadsheet Anda (lihat [Tab `Personal Broadcast Contacts`](#tab-personal-broadcast-contacts-broadcast-personal)).

Header baris pertama, persis:

| `contact_number` | `contact_name` | `status_delivery` |
|---|---|---|
| `081234567890` | Budi | |
| `628123456791` | Sari | |

- `contact_number` wajib. Format bebas: `0812…`, `812…`, `62812…`, atau `+62812…` — semuanya dibaca sebagai nomor yang sama.
- `contact_name` opsional; bila kosong, pratinjau menampilkan nomornya saja.
- `status_delivery` diisi bot: `✅` terkirim, `❌` gagal. Biarkan kosong saat menyiapkan data.
- Format kolom nomor sebagai **Plain text** agar awalan `0` tidak hilang. Kolom tambahan di kanan tidak disentuh bot.
- Nomor duplikat dihitung sekali (baris pertama dipakai); nomor tidak valid dilaporkan dan dilewati.

**Alur:**

1. Kirim `!sync`. Laporan memuat dua baris: grup dan personal, misalnya `Personal: 12 dimuat, 1 duplikat, 0 nomor tidak valid.`
2. Kirim pesan konten, lalu balas pesan itu dengan `!bcp`.
3. Bot mengirim pratinjau **hanya di chat pribadi** (self-chat akun broadcast atau DM owner–bot):
   ```
   Rencana broadcast personal — 12 penerima (sync: 4 Des 2026 14:03)
   Dilewati: 1 duplikat, 0 nomor tidak valid.

   1. Budi — 6281234567890
   2. 628123456791
   ...
   Perkiraan waktu: 10-20 menit.

   Reply !yes untuk kirim, !cancel untuk batal.
   ```
   Daftar panjang dipecah menjadi beberapa pesan (`bagian 1/2`, `bagian 2/2`). Semua penerima ditampilkan, tidak ada yang dipotong.
4. Balas **pesan pratinjau terakhir** dengan `!yes`. Balasan ke bagian lain ditolak dan diarahkan ke bagian terakhir.
5. Bot mengosongkan `status_delivery` lama, lalu mengirim berurutan dengan jeda yang sama seperti grup. Setelah selesai, ringkasan menyebut jumlah terkirim dan gagal.

**Yang perlu diketahui:**

- Pratinjau memakai hasil `!sync` terakhir. Jika daftar diubah lalu `!sync` dijalankan lagi, pratinjau lama tidak bisa dikonfirmasi — buat `!bcp` baru.
- Jika `!sync` personal gagal, pratinjau ditolak sampai sync berhasil.
- Jika pengosongan status lama gagal, broadcast **tidak dimulai**, agar `✅` lama tidak disangka hasil baru.
- Jika status gagal ditulis ke spreadsheet (mis. file Excel terkunci), pengiriman tetap jalan. Database tetap benar dan ringkasan menampilkan peringatan.
- Hanya satu broadcast boleh berjalan. Konfirmasi baru ditolak selama masih ada broadcast yang belum selesai.
- Hasil kirim yang tidak diketahui (bot mati tepat setelah mengirim) dibiarkan kosong dan **tidak dikirim ulang** oleh `!resume`.

### Mengelola Grup & Tag

- `!sync` menarik semua grup terbaru dari WhatsApp ke `data/groups.xlsx`, sekaligus membaca daftar kontak personal (laporan ditampilkan terpisah). Bot menulis: `group_id`, `group_name`, `status`, `member_count`, `last_synced`.
- Anda mengisi kolom `tag` secara manual di Excel (buka file, isi per grup). Multi-tag dipisah koma, contoh: `ai,webinar`.
- Grup baru: jalankan `!sync`, grup baru muncul sebagai baris baru dengan tag kosong, lalu Anda isi tag-nya.
- Grup di-rename: `!sync` memperbarui `group_name`, tag Anda tetap utuh.
- Grup yang Anda tinggal: `!sync` menandai `status=inactive`, tidak ikut broadcast.
- Jika sync grup gagal tetapi sync personal berhasil (atau sebaliknya), tahap yang berhasil tetap tersimpan dan laporannya menyebut tahap mana yang gagal.

Struktur kolom Excel (`data/groups.xlsx`, sheet "Groups"):

| group_id | group_name | tag | status | member_count | last_synced |
|---|---|---|---|---|---|

### Resume Jika Bot Mati Tengah Broadcast

Jika bot berhenti (crash / Ctrl+C / mati listrik) di tengah broadcast, baik grup maupun personal:
1. Jalankan `bun run start` lagi.
2. Setelah siap, bot mengirim notifikasi ke Anda:
   ```
   Ditemukan broadcast tertunda tag "ai" (8/15 terkirim). Sisa 7 belum diproses. Reply !resume untuk lanjut, !abort untuk batal.
   ```
   Untuk broadcast personal, pesannya menyebut `personal` dan hanya dikirim ke chat pribadi owner.
3. Kirim `!resume` untuk melanjutkan dari penerima yang belum dicoba, atau `!abort` untuk menghentikan sisanya.

`!resume` hanya memproses penerima yang belum dicoba. Penerima yang hasilnya tidak diketahui dilaporkan dan tidak dikirim ulang otomatis. `!abort` menghentikan pengiriman berikutnya, tetapi pesan yang sedang dalam perjalanan tidak bisa ditarik.

## Struktur File & Folder

```
wa-broadcast/
├── src/              kode bot
├── test/             unit test (jalankan dengan bun run test)
├── data/             runtime: groups.xlsx, groups-cache.json, contacts-cache.json, broadcast.db, media/ (tidak di-commit)
├── auth_info_baileys/  session WhatsApp (tidak di-commit)
├── config.json       config Anda (tidak di-commit)
├── config.example.json  template config
├── bot.err.log       detail error, dibuat hanya saat ada kegagalan (tidak di-commit)
└── package.json
```

`contacts-cache.json` adalah salinan daftar kontak personal hasil `!sync` terakhir. Jangan diedit manual — perubahan akan tertimpa pada `!sync` berikutnya.

## Troubleshooting

- **QR tidak muncul**: pastikan terminal mendukung ANSI. Coba terminal lain (Windows Terminal / cmd / PowerShell).
- **Log `Disconnected (kode 405)` berulang, QR tidak pernah muncul**: versi WhatsApp Web yang dikirim bot ditolak WhatsApp. Perbarui library: `bun add @whiskeysockets/baileys@latest`, lalu jalankan ulang.
- **Ingin detail error**: terminal hanya menampilkan ringkasan satu baris. Detail lengkap (waktu, tahap, stack trace) ditulis ke `bot.err.log` di folder proyek, hanya saat ada kegagalan. File ini diputar ke `bot.err.log.1` bila melewati 512 KB dan tidak berisi nomor telepon atau isi pesan. Hapus kapan saja.
- **Dump `Closing session: SessionEntry {...}`**: log internal libsignal yang memuat kunci sesi; sudah disaring otomatis dan tidak akan muncul lagi.
- **`!sync` gagal: file terkunci**: tutup `data/groups.xlsx` di Excel lalu jalankan `!sync` lagi.
- **Beberapa grup gagal menerima**: Anda mungkin sudah keluar dari grup, atau grup sudah dihapus. Tercatat sebagai `failed` dalam ringkasan.
- **Session kedaluwarsa / diminta scan QR lagi**: normal jika WhatsApp memutus perangkat tertaut. Hapus folder `auth_info_baileys/` lalu scan ulang QR.
- **Bot tidak merespons perintah**: pastikan `owner_number` di `config.json` benar (format `628xxx@c.us`) dan perintah dikirim dari nomor tersebut.
- **`!bcp hanya bisa dipakai dari chat pribadi`**: kirim dari self-chat akun broadcast atau DM owner–bot, bukan dari grup atau chat dengan nomor lain.
- **`Belum ada daftar personal. Jalankan !sync dulu.`**: tab kontak belum ada atau belum pernah disinkronkan. Buat tabnya (lihat bagian `!bcp`), lalu jalankan `!sync`.
- **`Daftar personal ditandai kedaluwarsa…`**: sync personal terakhir gagal. Perbaiki penyebabnya (tab hilang, file terkunci, akses Sheets), lalu `!sync` lagi.
- **`Daftar personal kosong`**: tab kontak ada tetapi belum berisi nomor valid. Isi `contact_number` lalu `!sync`.
- **`Daftar personal berubah. Jalankan !sync lalu buat !bcp baru.`**: daftar nomor berubah setelah pratinjau dibuat. Ini pengaman; buat pratinjau baru.
- **`status_delivery` tidak terisi**: pengiriman tetap berjalan, tetapi penulisan ke spreadsheet gagal. Cek `bot.err.log` dan ringkasan akhir. Status di database tetap benar; jalankan `!sync` untuk menyegarkan daftar.

## Migrasi Excel -> Google Sheets (backend "sheets")

Grup data bisa disimpan di **Google Sheets** (cloud) sehingga bisa diedit dari HP/mana pun. Bot memakai Apps Script Web App sebagai perantara — tanpa akun Cloud, tanpa dependensi tambahan.

Jika cukup pakai file lokal di satu komputer, biarkan `registry_backend` tetap `"excel"`. Bagian ini hanya untuk yang ingin beralih ke cloud.

### Kapan pakai backend sheets

- Ingin edit kolom `tag` dari HP / mana pun.
- Data grup tidak terikat satu komputer.

Jika cukup lokal, tetap pakai `"excel"`.

### Setup Google Sheets + Apps Script

1. Buka https://sheets.google.com → buat spreadsheet baru, beri nama.
2. Di spreadsheet → **Extensions → Apps Script**. Hapus isi `Code.gs`.
3. Buka file `src/registry/sheets-appsscript.gs` dari repo ini, salin seluruh isinya, paste ke editor Apps Script. **Save** (ikon disket).
4. **Extensions → Apps Script** → klik **Project Settings** (ikon gear) → **Script properties** → **Add property**:
   - Name: `SECRET`
   - Value: string acak ≥ 32 karakter. Buat dengan: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`
   - Simpan. Catat value-nya (dipakai di config).
5. Klik **Deploy → New deployment → setting gear → Web app**:
   - Description: `wa-broadcast-sync`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Klik **Deploy**. Salin URL Web App (`https://script.google.com/macros/s/.../exec`).

### Isi `config.json`

```json
{
  "registry_backend": "sheets",
  "sheets_webapp_url": "https://script.google.com/macros/s/.../exec",
  "sheets_secret": "<secret-dari-langkah-4>",
  "groups_cache_file": "data/groups-cache.json",
  "groups_file": "data/groups.xlsx",
  "contacts_cache_file": "data/contacts-cache.json",
  "contacts_sheet_name": "Personal Broadcast Contacts"
}
```

- `groups_file` **opsional**: bila diisi, setiap `!sync` juga menulis backup read-only ke file Excel itu (overwrite datar). Kosongkan bila tidak perlu backup xlsx.
- `contacts_cache_file` dan `contacts_sheet_name` **opsional**: keduanya punya default (`data/contacts-cache.json` dan `Personal Broadcast Contacts`), jadi `config.json` lama tetap valid tanpa diedit.
- Field `"registry_backend": "excel"` dan `"groups_file"` lama tetap berlaku jika ingin kembali ke mode lokal.

### (Opsional) Memigrasi tag dari Excel lama

Jika `data/groups.xlsx` sudah berisi tag, jalankan sekali:

```
!migrate
```

Bot membaca file itu dan menulis grup + tag lama ke Google Sheets. Lalu `!sync` untuk menarik roster WA terbaru.

### Tab `Personal Broadcast Contacts` (broadcast personal)

Untuk fitur `!bcp`, buat satu tab baru di spreadsheet yang sama. Tab ini **tidak dibuat otomatis** oleh bot maupun Apps Script — owner yang menyiapkannya sekali.

1. Klik **+** (Add sheet) di bagian bawah spreadsheet, beri nama `Personal Broadcast Contacts` (atau nama lain, lalu isi `contacts_sheet_name` di `config.json`).
2. Isi baris pertama dengan header berikut, persis:

   | `contact_number` | `contact_name` | `status_delivery` |
   |---|---|---|
   | `081234567890` | Budi | |
   | `628123456791` | Sari | |

3. Biarkan kolom `status_delivery` kosong; bot mengisinya dengan `✅`/`❌` saat broadcast.
4. Format kolom `contact_number` sebagai **Plain text** agar awalan `0` tidak hilang. Kolom tambahan di kanan boleh ditambahkan — bot tidak mengubahnya.
5. Jalankan `!sync`, lalu pakai `!bcp` seperti dijelaskan di [Broadcast ke Personal](#broadcast-ke-personal-bcp).

Tab `Groups` tidak perlu diubah.

> Taruh tab kontak di Google Sheets, **bukan** di `data/groups.xlsx`. File lokal itu hanya backup read-only yang ditulis ulang (datar) setiap `!sync`, sehingga tab tambahan di dalamnya akan hilang.

### Action Apps Script untuk kontak personal

Selain `sync` dan `migrate`, `sheets-appsscript.gs` versi terbaru menambahkan tiga action yang dipakai bot:

| Action | Isi permintaan | Hasil |
|---|---|---|
| `getContacts` | `{ sheet }` | `{ ok, rows: [{ contact_number, contact_name, row }] }`; tab tidak ada → `{ ok: false, error: 'sheet not found' }` |
| `updateDelivery` | `{ sheet, updates: [{ number, status_delivery }] }` | `{ ok, updated, missing }` |
| `clearDelivery` | `{ sheet, updates: [{ number }] }` | `{ ok, updated, missing }`, status diisi string kosong |

Pencocokan nomor memakai normalisasi yang sama dengan bot, sehingga `0812…`, `812…`, `62…`, dan `+62…` mengenai baris yang sama. Action ini hanya menulis kolom `status_delivery`; kolom lain tidak disentuh.

**Setelah memperbarui `sheets-appsscript.gs`, wajib redeploy:** Deploy → **Manage deployments** → ikon pensil pada deployment yang ada → **Version: New version** → **Deploy**. Jangan hanya Save, dan jangan buat deployment baru (agar URL Web App tidak berubah).

### Alur harian (setelah setup)

1. Edit kolom `tag` grup dan daftar nomor di Google Sheets (browser/HP).
2. Kirim `!sync` → bot merges roster WA ke Sheets (nama/status/count terbaru, tag Anda utuh), membaca tab kontak, lalu refresh cache lokal.
3. Kirim `!broadcast !<tag>` untuk grup atau `!bcp` untuk daftar personal → bot baca cache lokal (bisa jalan tanpa internet) → rencana → `!yes`.

`data/groups.xlsx` (jika diset) hanyalah backup read-only — **jangan edit di sana**, akan tertimpa tiap `!sync`. Edit tag di Google Sheets.

### Troubleshooting sheets

- **"Gagal sync ke Google Sheets: unauthorized"** — secret di `config.json` tidak cocok dengan Script Property `SECRET`. Cek kembali langkah 4 & 5.
- **URL salah / sendok offline** — periksa `sheets_webapp_url`, koneksi internet, dan coba lagi.
- **Perubahan `.gs` tidak berpengaruh** — Apps Script butuh **redeploy**: Deploy → **Manage deployments** → klik ikon edit (pensil) pada deployment → **Version: New version** → Deploy. Bukan sekadar Save.
- **URL berubah saat redeploy** — gunakan **Manage deployments → edit deployment yang ada** (dengan memilih "New version") agar URL Web App tetap sama.
- **Quota Apps Script** — cukup untuk pemakaian personal (~20.000 eksekusi/hari).
- **`Sync personal gagal: tab "Personal Broadcast Contacts" belum ada`** — buat tabnya di spreadsheet sesuai langkah di atas, lalu `!sync` lagi.

**Jika Anda mengubah `src/registry/sheets-appsscript.gs`:** redeploy Apps Script (lihat troubleshooting di atas) **dan** perbarui bagian README ini bila langkah setup berubah.
