# WA Broadcast Bot — Google Sheets Registry Migration (Design Spec)

- **Date**: 2026-08-13
- **Status**: Approved (pending implementation)
- **Author**: nabil (via brainstorming session)

---

## 1. Problem Statement

Grup data saat ini disimpan di `data/groups.xlsx` (file lokal, via `exceljs`). Keterbatasan: hanya bisa diedit (kolom `tag`) dari satu komputer, dan data terikat ke mesin lokal. Bot sudah dirancang dengan interface registry yang pluggable (`src/registry/interface.js`) dan factory yang membaca `config.registry_backend` — stub `'sheets'` sudah ada (`src/registry/index.js:7`), dan README serta spec lama (§19) menyebut migrasi Google Sheets sebagai TODO.

Tujuan: memindahkan sumber kebenaran data grup ke Google Sheets (cloud) sehingga tag bisa diedit dari HP/mana pun dan tidak terikat satu komputer, tanpa mengubah perintah bot maupun logic broadcast.

## 2. Goals

- Sumber kebenaran tag grup = Google Sheets (cloud), di-edit user langsung di browser/HP.
- Bot tetap bisa broadcast saat offline via cache lokal.
- SQLite (`data/broadcast.db`) untuk antrian broadcast **tidak** disentuh — hanya data grup yang pindah.
- `!sync` tetap satu perintah: tarik roster WA, merge ke Sheets (row-level, kolom user utuh), refresh cache.
- `data/groups.xlsx` menjadi backup read-only (ditulis tombol dari hasil Sheets) agar masih bisa dibuka di Excel.
- Setelah migrasi, user mengelola (edit tag, rename koreksi) lewat Google Sheets, bukan file lokal.
- README wajib berisi panduan setup Apps Script; perubahan yang menyentuh Apps Script wajib konfirmasi + update README (rule maintenance).
- Perintah bot (`!sync`, `!broadcast !<tag>`, `!grouptags`, dst) dan alur broadcast **tidak berubah** bagi user.

## 3. Non-Goals (for now)

- Migrasi antrian broadcast (SQLite) ke spreadsheet — SQLite tetap untuk transactional safety saat resume.
- Personalisasi template per-grup, cron, web dashboard, multi-user, cloud deployment.
- Tingkat throttling/warm-up tambahan (tetap sesuai spec lama).
- Integrasi `googleapis` / GCP service account — dipilih Apps Script Web App (Pendekatan B) untuk setup paling ringan.

## 4. User Stories

1. **Setup**: User membuat spreadsheet Google, paste source Apps Script (`src/registry/sheets-appsscript.gs`), set secret, deploy Web App, isi `config.json` dengan `registry_backend:"sheets"`.
2. **Migrasi (opsional)**: Jika punya `data/groups.xlsx` berisi tag, runner `!migrate` sekali → tag lama dipindah ke sheet. Lalu `!sync`.
3. **Edit tag dari HP**: User buka spreadsheet di HP, isi kolom `tag` (mis. `ai,webinar`).
4. **Broadcast**: User reply pesan konten dengan `!broadcast !ai`. Bot baca tag dari cache lokal → rencana → `!yes` → kirim. Jalan tanpa internet asal sudah pernah `!sync`.
5. **Sync harian**: `!sync` → bot tarik roster WA, merge row-level ke Sheets (nama/status/count terbaru, tag user utuh), tulis cache JSON + backup `data/groups.xlsx`.
6. **Backup dibuka di Excel**: User buka `data/groups.xlsx` (read-only backup) kapan pun, bahkan offline.

## 5. Architecture Overview

Sumber kebenaran grup = Google Sheets. Bot berkomunikasi dengan Sheets lewat Apps Script Web App (HTTP POST + secret). Cache lokal JSON untuk broadcast offline. `data/groups.xlsx` = backup read-only.

```
own WA            !sync                 +------------------------------+
  |  roster fetch (groupFetchAllParticipating)
  v                                        |   Google Sheets (cloud)   |
+----------+   registry.syncGroups(groups) |  = source of truth (tag)  |
|  sync.js | ----------------------------->|   edited by user in UI    |
+----------+                               +-------------+-------------+
                                                 ^ Apps Script Web App
                                                 | doPost route: sync/read/migrate
                                                 | row-level merge by group_id
    bot domain                            +------+-------+
    GET/POST webhook (fetch, no deps)     | SheetsRegistry|-> writes rows
                                          +------+-------+         |
                                                 |                 v
                                                 |      data/groups-cache.json
                                                 v          (cache, offline read)
                                       +---------------+     / broadcast reads cache
                                       | xlsx-backup.js | -> data/groups.xlsx (backup)
                                       +---------------+
```

### Key components

- **`src/registry/sheets.js`** (baru): `SheetsRegistry extends GroupRegistry`. `syncGroups` POST ke webhook lalu tulis cache + backup; `getGroupsByTag` / `getAllTags` baca cache lokal.
- **`src/registry/xlsx-backup.js`** (baru): pure helper `writeXlsxBackup(filePath, rows)` — overwrite datar xlsx (sheet `Groups`).
- **`src/registry/sheets-appsscript.gs`** (baru): source Apps Script yang di-ship di repo, di-paste user ke Script Editor. Implementasi route `sync` / `read` / `migrate` + secret gate + row-level merge via `SpreadsheetApp`.
- **`src/registry/index.js`** (ubah): factory sambungkan case `'sheets'`, dan export helper `backendLabel(config)`.
- **`src/registry/interface.js`**: tidak berubah.
- **`src/commands/sync.js` / `broadcast.js`** (ubah): hanya string user-facing jadi backend-aware.
- **`src/config.js`** (ubah): validasi field wajib untuk backend `sheets`.

### Bot-managed vs user-managed columns

| Kolom | Dikelola | Perilaku pada sync |
|---|---|---|
| `group_id` | Bot | Kunci upsert; tak pernah berubah |
| `group_name` | Bot | Di-update bila grup di-rename |
| `tag` | **User** | Tak pernah ditimpa bot (sumber di Sheets) |
| `status` | Bot | `active` bila masih anggota, `inactive` bila keluar |
| `member_count` | Bot | Di-update tiap sync |
| `last_synced` | Bot | Timestamp sync |

Kolom A–F = milik bot. Kolom G+ = bebas untuk catatan user, tidak pernah disentuh (read/write range dibatasi 6 kolom).

## 6. Permintaan & Alur `!sync`

Alur `!sync` (tidak berubah di handler, hanya string pesan):

1. `sync.js` tarik roster WA via `groupFetchAllParticipating` (loop retry 3x, selaras `src/commands/sync.js:5`).
2. `registry.syncGroups(groups)` → `SheetsRegistry`:
   - POST `{action:'sync', secret, groups:[{id,name,memberCount}]}` ke webhook, `AbortController` timeout 30 skan.
   - Apps Script row-level merge by `group_id` (update kolom bot A–F; grup baru → baris baru `tag` kosong; grup hilang → `status='inactive'`; **kolom `tag` & G+ utuh**).
   - Apps Script kembalikan `{ok, added, updated, inactive, rows:[semua baris hasil merge]}`.
   - `SheetsRegistry` tulis `rows` ke cache JSON; lalu (jika backup diset) panggil `writeXlsxBackup`.
3. Return `{ added, updated, inactive, backupError? }` ke `sync.js` untuk balasan.

**Urutan short-circuit:** Sheets → cache → xlsx. Jika Sheets gagal → seluruh sync gagal, cache & xlsx **tidak** berubah (cache lama tetap dipakai broadcast). Jika cache tulis gagal → lempar (cache adalah inti). Jika backup xlsx gagal → **jangan lempar**; jadi `backupError` = peringatan saja.

**Return shape:** `syncGroups` kini bisa bawa `backupError` opsional (string/null). `interface.js` tidak menyebut return shape, jadi bebas. `sync.js` memeriksa `backupError` dan menambah peringatan ke balasan. `ExcelRegistry` tidak pernah set field ini → backward compatible.

## 7. Cache Lokal (`data/groups-cache.json`)

Dibuat saat `!sync` sukses; dibaca `getGroupsByTag` / `getAllTags` tiap panggilan (selaras `ExcelRegistry._readAll` yang baca file tiap kali; volume rendah & file kecil). Gitignored.

```json
{
  "synced_at": "2026-08-13T10:00:00.000Z",
  "rows": [
    { "group_id": "120363...@g.us", "group_name": "Komunitas AI", "tag": "ai,webinar", "status": "active", "member_count": 142 }
  ]
}
```

Cache hilang (belum pernah sync) → `getGroupsByTag` return `[]`, `getAllTags` return `{}`. Handler sudah balas "Tidak ada grup... jalankan !sync" (`broadcast.js:42`). Filter logika sama persis `ExcelRegistry` (`parseTags`, filter `status==='active'`).

## 8. Apps Script Web App

- **Source**: `src/registry/sheets-appsscript.gs` (di-ship di repo, version-controlled). User salin isinya ke Script Editor spreadsheet.
- **Sheet layout** (`Groups`, header baris 1): `group_id | group_name | tag | status | member_count | last_synced`.
- **Single `doPost(e)`**, route by `e.parameter.action` (atau body JSON):

| action | input | kelakuan | output |
|---|---|---|---|
| `sync` | `{secret, groups:[{id,name,memberCount}]}` | Row-level merge by `group_id` (kolom A–F; `tag`/G+ utuh); baris baru untuk grup baru; `status='inactive'` untuk grup hilang | `{ok, added, updated, inactive, rows:[semua baris]}` |
| `read` | `{secret}` | Baca semua baris | `{ok, rows:[...]}` |
| `migrate` | `{secret, rows:[{group_id,group_name,tag,status,member_count}]}` | Upsert by `group_id` (**tag ikut**, karena pemindahan dari xlsx lama) | `{ok, count, rows}` |

- **Secret gate**: secret dicek di awal tiap request; cocok → lanjut, tidak → `{ok:false, error:'unauthorized'}` (HTTP 200, agar tidak bocor info ke log Apps Script). Secret disimpan sebagai **Script Property** (`PropertiesService.getScriptProperties().getProperty('SECRET')`), tidak hardcode di source.
- **Deploy**: Execute as **Me**, Who has access **Anyone** (webhook butuh akses publik; secret gate yang jaga).
- **Quota**: ~20.000 URL-fetch/hari consumer, batas eksekusi 6 menit/script. `!sync` = 1 POST. `!broadcast` tidak panggil webhook (baca cache). Aman untuk pemakaian personal.

## 9. Config & Validasi

`config.example.json` (tambah field sheets, pertahankan excel):

```json
{
  "owner_number": "62812xxxxx@c.us",
  "registry_backend": "excel",
  "groups_file": "data/groups.xlsx",
  "delay_min_sec": 30,
  "delay_max_sec": 90,
  "db_path": "data/broadcast.db",
  "media_dir": "data/media",
  "sheets_webapp_url": "",
  "sheets_secret": "",
  "groups_cache_file": "data/groups-cache.json"
}
```

`src/config.js` validasi baru:

- `BACKENDS` tetap `['excel','sheets']` (sudah ada `src/config.js:4`).
- `registry_backend==='sheets'` → wajib: `sheets_webapp_url` (non-empty), `sheets_secret` (non-empty, ≥16 char), `groups_cache_file`.
- `registry_backend==='excel'` → wajib `groups_file` (sudah ada `src/config.js:18`).
- `groups_file` saat `'sheets'` → **opsional**; path backup xlsx bila diset (mengaktifkan backup), kosong = tidak ada backup.
- `groups_cache_file` saat `'excel'` → diabaikan (tidak wajib/tidak divalidasi).
- Tidak ada field dihapus → config lama tetap valid (backward compatible).

**Peran `groups_file` per backend:**

| backend | `groups_file` | peran |
|---|---|---|
| `excel` | wajib | sumber kebenaran (dimerger ExcelRegistry) |
| `sheets` | opsional | path backup xlsx; bila diset → backup tulis tiap sync |

## 10. Factory & Helper `backendLabel`

`src/registry/index.js` ubah case `'sheets'` (sebelumnya throw):

```js
case 'sheets':
  return new SheetsRegistry({
    webappUrl: config.sheets_webapp_url,
    secret: config.sheets_secret,
    cacheFile: config.groups_cache_file,
    backupFile: config.groups_file || null
  });
```

Tambahkan helper `backendLabel(config)` → `'Excel'` untuk backend `excel`, `'Google Sheets'` untuk `sheets`. Digunakan di `sync.js` / `broadcast.js` untuk string user-facing.

## 11. Perubahan Handler (hanya string user-facing)

Logic handler **tidak berubah** — memakai interface. Hanya teks balasan yang menyebut "Excel" jadi backend-aware:

| File | Baris | Sekarang | Jadi |
|---|---|---|---|
| `src/commands/sync.js:31` | error catch | `Gagal sync ke Excel: ... Pastikan file groups.xlsx tidak terbuka di Excel.` | `Gagal sync ke {label}: {msg}` + suffix kontekstual (excel: "tutup file"; sheets: "cek URL/secret/koneksi") |
| `src/commands/broadcast.js:42` | empty tag | `... cek tag di Excel.` | `... cek tag di {label}.` |
| `src/commands/sync.js:27` | sukses | `Sync selesai: +N baru, ...` | tambah `\n⚠ Backup Excel gagal: {backupError}` bila ada |

`writeXlsxBackup` dipanggil **di dalam** `SheetsRegistry.syncGroups`, bukan di handler — handler tidak tahu soal backup.

## 12. `!migrate` Command (Fase 2, opsional)

- `src/commands/migrate.js` (baru) + registrasi di parser + test.
- Baca `data/groups.xlsx` lama (pola `ExcelRegistry._readAll` → `{group_id, group_name, tag, status, member_count}`), POST `{action:'migrate', secret, rows}` ke Apps Script. Apps Script upsert by `group_id` (**tag ikut**). Return `{ok, rows}` → tulis cache + backup. Lalu `!sync` normal untuk tarik roster WA terbaru.
- **Dipisah ke fase 2** karena bukan jalur kritis inti; migrasi bisa juga dilakukan manual copy-paste dari xlsx ke sheet.

## 13. README — Panduan Setup Apps Script (wajib, bagian deliverable)

Ganti section "Migrasi Excel -> Google Sheets (TODO)" (README baris 144) menjadi panduan lengkap:

1. **Kapan pakai backend sheets** — jika ingin edit tag dari HP/manapun, data tidak terikat 1 komputer. Jika cukup lokal, tetap pakai `excel`.
2. **Setup Google Sheets + Apps Script** (langkah bernomor):
   - Buka sheets.google.com → buat spreadsheet → Extensions → Apps Script.
   - Hapus `Code.gs` default; buka `src/registry/sheets-appsscript.gs` dari repo, salin seluruh isi, paste. Save.
   - Set Script Property `SECRET` (Project Settings → Script properties): string acak ≥32 char.
   - Deploy → New deployment → type **Web app**: Description `wa-broadcast-sync`, Execute as **Me**, Who has access **Anyone**. Salin URL Web App.
3. **Isi `config.json`** dengan `registry_backend:"sheets"`, `sheets_webapp_url`, `sheets_secret`, `groups_cache_file`; `groups_file` opsional (backup xlsx).
4. **(Opsional) Migrasi** — `!migrate` sekali dari xlsx lama.
5. **Alur harian** — edit tag di Google Sheets → `!sync` → `!broadcast !tag`. `data/groups.xlsx` = backup read-only (jangan diedit; akan tertimpa sync berikutnya).
6. **Troubleshooting sheets** — URL/secret salah; redeploy package; quota Apps Script; URL berubah saat redeploy.

**Catatan maintenance di README:** "Jika mengubah `src/registry/sheets-appsscript.gs`, **redeploy** Apps Script (New deployment, bukan Save saja) dan update bagian README ini bila langkah berubah."

## 14. AGENTS.md — Rule Maintenance Apps Script

Tambah baris konvensi proyek di AGENTS.md:

> **Apps Script maintenance rule:** Sebelum mengubah `src/registry/sheets-appsscript.gs`, mintakan konfirmasi user. Setelah ubah, pastikan README bagian setup Apps Script masih akurat (langkah deploy, property, field config); update bila perlu. Ingat user bahwa Apps Script perlu redeploy ("New deployment") agar perubahan aktif.

## 15. `.gitignore`

Tambah `data/groups-cache.json` (runtime artifact, selaras `data/broadcast.db` dll yang sudah gitignored).

## 16. Error Handling

| Kasus | Perilaku |
|---|---|
| Webhook unreachable / timeout | `SheetsRegistry.syncGroups` lempar; `sync.js` loop retry 3x (selaras `src/commands/sync.js:24`); cache/xlsx tidak berubah |
| Webhook `ok:false` (secret salah, dst) | lempar error dengan pesan; retry di `sync.js` |
| Tulis cache gagal | lempar; sync gagal seluruhnya |
| Backup xlsx gagal (file terkunci) | **tidak** lempar; `backupError` diisi; balasan beri peringatan; sync dianggap sukses |
| Cache hilang | `getGroupsByTag`→`[]`, `getAllTags`→`{}`; handler balas "jalankan !sync" |
| Secret tidak cocok di Apps Script | `{ok:false, error:'unauthorized'}` (HTTP 200) |

## 17. Testing

Konvensi: `node:test` + `node:assert`, tmp dir via `os.tmpdir()`, no mock lib. `SheetsRegistry` punya metode `_post(action, payload)` (default global `fetch`) yang bisa di-override di test (subclass/instance assignment) tanpa webhook sungguhan.

**`test/registry.test.js` (tambah):**

| Test | Kelakuan |
|---|---|
| `syncGroups posts sync action & writes cache` | Fake `_post` return `{ok, added:1, rows:[...]}` → cache JSON tertulis, return `{added:1, backupError:undefined}` |
| `syncGroups does not update cache when sheets returns ok:false` | Fake `_post` return `{ok:false, error:'unauthorized'}` → lempar, cache lama utuh |
| `syncGroups backup failure is non-fatal` | `_post` OK + cache OK + `writeXlsxBackup` throw → return `backupError` terisi, tidak lempar |
| `getGroupsByTag reads cache, filters active + tag` | Tulis cache manual → filter; tidak panggil `_post` |
| `getAllTags reads cache` | Baca cache manual → `{tag: count}` |
| `getGroupsByTag returns [] when cache missing` | Cache tak ada → `[]` |
| `createRegistry returns SheetsRegistry for sheets backend` | Instance check + terima config sheets |
| `createRegistry passes backupFile from groups_file` | `backupFile` ter-set; null bila `groups_file` kosong |

**`test/xlsx-backup.test.js` (baru):**

| Test | Kelakuan |
|---|---|
| `writeXlsxBackup creates file with header + rows` | Baca balik pakai exceljs; cek header & baris |
| `writeXlsxBackup overwrites existing file flat` | Tulis file lama + edit → overwrite → tag lama hilang (read-only semantics) |

Test lock file di Windows tidak andal → didokumentasikan sebagai limitation, tidak diuji.

**`test/config.test.js` (tambah):**

| Test | Kelakuan |
|---|---|
| `loadConfig accepts sheets backend with required fields` | Valid pass |
| `loadConfig throws when sheets missing sheets_webapp_url` | `/sheets_webapp_url/` |
| `loadConfig throws when sheets missing sheets_secret` | `/sheets_secret/` |
| `loadConfig throws when sheets_secret too short` | `/sheets_secret/` (<16) |
| `loadConfig throws when sheets missing groups_cache_file` | `/groups_cache_file/` |
| `loadConfig accepts sheets without groups_file (no backup)` | Valid — `groups_file` opsional |

**Tidak ada test Apps Script** — Apps Script hidup di Google, tidak dieksekusi dari Node. Source `.gs` di-ship sebagai referensi. `npm test` tetap harus lulus 81+ (existing) + test baru.

## 18. Sekuens Implementasi

1. **Config & validasi** — `src/config.js` + `config.example.json` + tests.
2. **`xlsx-backup.js`** helper + test (pure fn, tak butuh webhook).
3. **`sheets-appsscript.gs`** source (referensi, tidak dieksekusi Node): `doPost` route `sync`/`read`/`migrate` + secret gate + row-level merge.
4. **`SheetsRegistry`** (`src/registry/sheets.js`) + test (inject `_post`).
5. **Factory** `src/registry/index.js` — case `'sheets'` + helper `backendLabel`; update test `createRegistry`.
6. **Handler string** — `sync.js` & `broadcast.js` backend-aware.
7. **`!migrate`** (fase 2) — `src/commands/migrate.js` + registrasi + test.
8. **README + AGENTS.md + `.gitignore`**.

## 19. Risiko & Mitigasi

- **Redeploy bukan save** — user lupa redeploy → webhook versi lama. Mitigasi: README tegaskan + AGENTS.md rule.
- **Secret di config** — config gitignored, secret panjang acak, scope 1 spreadsheet. README anjurkan regenerate bila curiga bocor.
- **URL Web App berubah saat redeploy** — "New deployment" beri URL baru. Mitigasi: README catat gunakan "Manage deployments" → edit existing agar URL stabil (URL stabil saat edit deployment existing). Akan diverifikasi saat implementasi.
- **Cache hilang saat belum pernah sync** — return `[]`, handler balas "jalankan !sync".

## 20. Open Items / Keputusan

- **Backend**: Apps Script Web App (Pendekatan B) dipilih — tanpa GCP/service account/googleapis, setup paling ringan untuk bot personal. Resiko: secret token di config (dimitigasi), bukan signed JWT; jika nanti butuh skala/integrasi Google lain, `googleapis` (Pendekatan A) lebih berskala.
- **xlsx backup**: read-only, overwrite datar dari hasil Sheets, bukan merge-preserving — agar satu sumber kebenaran (Sheets), hindari konflik tag.
- **Cache**: write-through saat `!sync`; broadcast baca cache (offline).
- **SQLite**: tetap untuk antrian broadcast (transactional safety saat resume).
- **`!migrate`**: fase 2 opsional.
