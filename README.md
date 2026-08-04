# WA Broadcast Bot

Bot WhatsApp untuk mengirim broadcast pesan ke grup secara otomatis berdasarkan tag. Berjalan di komputer Anda menggunakan akun WhatsApp Anda sendiri, via protokol WhatsApp Multi-Device (Baileys) — **tanpa browser/Chrome**.

## Prasyarat

- Node.js versi 18 atau lebih baru
- WhatsApp aktif di ponsel Anda (untuk scan QR pertama kali)
- Windows / macOS / Linux

## Setup Awal

1. Install dependency:
   ```
   npm install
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
   npm start
   ```
5. QR code akan muncul di terminal. Buka WhatsApp di ponsel → Menu → Perangkat Tertaut → Tautkan perangkat → scan QR. Session tersimpan di folder `auth_info_baileys/`.
6. Setelah "Client is ready." muncul, kirim `!sync` dari WhatsApp Anda (ke akun sendiri / chat apa pun). Bot akan membuat file `data/groups.xlsx` berisi semua grup Anda.

## Menjalankan Bot

- Start: `npm start`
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
1. Jalankan `npm start` lagi.
2. Setelah siap, bot mengirim notifikasi ke Anda:
   ```
   Ditemukan broadcast tertunda tag "ai" (8/15 terkirim). Reply !resume untuk lanjut, !abort untuk batal.
   ```
3. Kirim `!resume` untuk melanjutkan dari grup yang belum terkirim, atau `!abort` untuk membatalkan.

## Struktur File & Folder

```
wa-broadcast/
├── src/              kode bot
├── test/             unit test (jalankan dengan npm test)
├── data/             runtime: groups.xlsx, broadcast.db, media/ (tidak di-commit)
├── auth_info_baileys/  session WhatsApp (tidak di-commit)
├── config.json       config Anda (tidak di-commit)
├── config.example.json  template config
└── package.json
```

## Troubleshooting

- **QR tidak muncul**: pastikan terminal mendukung ANSI. Coba terminal lain (Windows Terminal / cmd / PowerShell).
- **`!sync` gagal: file terkunci**: tutup `data/groups.xlsx` di Excel lalu jalankan `!sync` lagi.
- **Beberapa grup gagal menerima**: Anda mungkin sudah keluar dari grup, atau grup sudah dihapus. Tercatat sebagai `failed` dalam ringkasan.
- **Session kedaluwarsa / diminta scan QR lagi**: normal jika WhatsApp memutus perangkat tertaut. Hapus folder `auth_info_baileys/` lalu scan ulang QR.
- **Bot tidak merespons perintah**: pastikan `owner_number` di `config.json` benar (format `628xxx@c.us`) dan perintah dikirim dari nomor tersebut.

## Migrasi Excel -> Google Sheets (TODO)

Belum diimplementasikan. Saat dibutuhkan, bot akan mendukung backend Google Sheets tanpa mengubah perintah (lihat `docs/superpowers/specs/2026-08-04-wa-broadcast-design.md` bagian 19).
