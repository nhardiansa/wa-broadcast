# WA Broadcast Bot

Bot WhatsApp untuk mengirim broadcast pesan ke grup secara otomatis berdasarkan tag. Berjalan di komputer Anda menggunakan akun WhatsApp Anda sendiri, via protokol WhatsApp Multi-Device (Baileys) — **tanpa browser/Chrome**.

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
6. Setelah "Client is ready." muncul, kirim `!sync` dari WhatsApp Anda (ke akun sendiri / chat apa pun). Bot akan membuat file `data/groups.xlsx` berisi semua grup Anda.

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

Catatan: WhatsApp versi baru menyamarkan chat antar-akun dan self-chat dengan Linked ID (`@lid`), bukan nomor `@c.us`. Bot sudah menangani ini — `isOwner` resolve `@lid` ke nomor asli via contact lookup.

## Berinteraksi dengan Bot

Hanya nomor `owner_number` di config (atau Akun Broadcast sendiri via self-chat) yang bisa memberi perintah. Pesan perintah dari nomor lain diabaikan.

### Daftar Perintah

| Perintah | Bentuk | Fungsi |
|---|---|---|
| `!sync` | pesan biasa | Tarik semua grup terbaru ke Excel |
| `!broadcast !<tag>` | reply pesan konten | Buat rencana broadcast ke grup ber-tag `<tag>` |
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

### Mengelola Grup & Tag

- `!sync` menarik semua grup terbaru dari WhatsApp ke `data/groups.xlsx`. Bot menulis: `group_id`, `group_name`, `status`, `member_count`, `last_synced`.
- Anda mengisi kolom `tag` secara manual di Excel (buka file, isi per grup). Multi-tag dipisah koma, contoh: `ai,webinar`.
- Grup baru: jalankan `!sync`, grup baru muncul sebagai baris baru dengan tag kosong, lalu Anda isi tag-nya.
- Grup di-rename: `!sync` memperbarui `group_name`, tag Anda tetap utuh.
- Grup yang Anda tinggal: `!sync` menandai `status=inactive`, tidak ikut broadcast.

Struktur kolom Excel (`data/groups.xlsx`, sheet "Groups"):

| group_id | group_name | tag | status | member_count | last_synced |
|---|---|---|---|---|---|

### Resume Jika Bot Mati Tengah Broadcast

Jika bot berhenti (crash / Ctrl+C / mati listrik) di tengah broadcast:
1. Jalankan `bun run start` lagi.
2. Setelah siap, bot mengirim notifikasi ke Anda:
   ```
   Ditemukan broadcast tertunda tag "ai" (8/15 terkirim). Reply !resume untuk lanjut, !abort untuk batal.
   ```
3. Kirim `!resume` untuk melanjutkan dari grup yang belum terkirim, atau `!abort` untuk membatalkan.

## Struktur File & Folder

```
wa-broadcast/
├── src/              kode bot
├── test/             unit test (jalankan dengan bun run test)
├── data/             runtime: groups.xlsx, groups-cache.json, broadcast.db, media/ (tidak di-commit)
├── auth_info_baileys/  session WhatsApp (tidak di-commit)
├── config.json       config Anda (tidak di-commit)
├── config.example.json  template config
└── package.json
```

## Troubleshooting

- **QR tidak muncul**: pastikan terminal mendukung ANSI. Coba terminal lain (Windows Terminal / cmd / PowerShell).
- **Log `Disconnected (kode 405)` berulang, QR tidak pernah muncul**: versi WhatsApp Web yang dikirim bot ditolak WhatsApp. Perbarui library: `bun add @whiskeysockets/baileys@latest`, lalu jalankan ulang.
- **Ingin detail error**: terminal hanya menampilkan ringkasan satu baris. Detail lengkap (waktu, tahap, stack trace) ditulis ke `bot.err.log` di folder proyek, hanya saat ada kegagalan. File ini diputar ke `bot.err.log.1` bila melewati 512 KB dan tidak berisi nomor telepon atau isi pesan. Hapus kapan saja.
- **Dump `Closing session: SessionEntry {...}`**: log internal libsignal yang memuat kunci sesi; sudah disaring otomatis dan tidak akan muncul lagi.
- **`!sync` gagal: file terkunci**: tutup `data/groups.xlsx` di Excel lalu jalankan `!sync` lagi.
- **Beberapa grup gagal menerima**: Anda mungkin sudah keluar dari grup, atau grup sudah dihapus. Tercatat sebagai `failed` dalam ringkasan.
- **Session kedaluwarsa / diminta scan QR lagi**: normal jika WhatsApp memutus perangkat tertaut. Hapus folder `auth_info_baileys/` lalu scan ulang QR.
- **Bot tidak merespons perintah**: pastikan `owner_number` di `config.json` benar (format `628xxx@c.us`) dan perintah dikirim dari nomor tersebut.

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

3. Biarkan kolom `status_delivery` kosong; bot mengisinya saat broadcast.
4. Format kolom `contact_number` sebagai **Plain text** agar awalan `0` tidak hilang. Kolom tambahan di kanan boleh ditambahkan — bot tidak mengubahnya.

Tab `Groups` tidak perlu diubah.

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

1. Edit kolom `tag` langsung di Google Sheets (browser/HP).
2. Kirim `!sync` → bot merges roster WA ke Sheets (nama/status/count terbaru, tag Anda utuh) dan refresh cache lokal.
3. Kirim `!broadcast !<tag>` → bot baca cache lokal (bisa jalan tanpa internet) → rencana → `!yes`.

`data/groups.xlsx` (jika diset) hanyalah backup read-only — **jangan edit di sana**, akan tertimpa tiap `!sync`. Edit tag di Google Sheets.

### Troubleshooting sheets

- **"Gagal sync ke Google Sheets: unauthorized"** — secret di `config.json` tidak cocok dengan Script Property `SECRET`. Cek kembali langkah 4 & 5.
- **URL salah / sendok offline** — periksa `sheets_webapp_url`, koneksi internet, dan coba lagi.
- **Perubahan `.gs` tidak berpengaruh** — Apps Script butuh **redeploy**: Deploy → **Manage deployments** → klik ikon edit (pensil) pada deployment → **Version: New version** → Deploy. Bukan sekadar Save.
- **URL berubah saat redeploy** — gunakan **Manage deployments → edit deployment yang ada** (dengan memilih "New version") agar URL Web App tetap sama.
- **Quota Apps Script** — cukup untuk pemakaian personal (~20.000 eksekusi/hari).

**Jika Anda mengubah `src/registry/sheets-appsscript.gs`:** redeploy Apps Script (lihat troubleshooting di atas) **dan** perbarui bagian README ini bila langkah setup berubah.
