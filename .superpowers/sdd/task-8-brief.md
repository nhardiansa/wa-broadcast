## Task 8: README guide, AGENTS.md rule, gitignore verify

**Files:**
- Modify: `README.md`
- Create: `AGENTS.md`
- Verify (no change): `.gitignore` already ignores `data/` (covers `data/groups-cache.json`)

**Interfaces:**
- Produces: full Apps Script setup guide replacing the README "Migrasi Excel -> Google Sheets (TODO)" section; project `AGENTS.md` with the Apps Script maintenance rule.

- [ ] **Step 1: Replace the README TODO section (§ "Migrasi Excel -> Google Sheets (TODO)", original lines 144-145)**

Replace that final section with:

```markdown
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
  "groups_file": "data/groups.xlsx"
}
```

- `groups_file` **opsional**: bila diisi, setiap `!sync` juga menulis backup read-only ke file Excel itu (overwrite datar). Kosongkan bila tidak perlu backup xlsx.
- Field `"registry_backend": "excel"` dan `"groups_file"` lama tetap berlaku jika ingin kembali ke mode lokal.

### (Opsional) Memigrasi tag dari Excel lama

Jika `data/groups.xlsx` sudah berisi tag, jalankan sekali:

```
!migrate
```

Bot membaca file itu dan menulis grup + tag lama ke Google Sheets. Lalu `!sync` untuk menarik roster WA terbaru.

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
```

- [ ] **Step 2: Update the "Struktur File & Folder" tree line for `data/`**

In `README.md` line 129, change:

```markdown
├── data/             runtime: groups.xlsx, broadcast.db, media/ (tidak di-commit)
```

to:

```markdown
├── data/             runtime: groups.xlsx, groups-cache.json, broadcast.db, media/ (tidak di-commit)
```

- [ ] **Step 3: Create `AGENTS.md` (project root)**

```markdown
# Project Conventions

## Apps Script maintenance rule

Sebelum mengubah `src/registry/sheets-appsscript.gs`, mintakan konfirmasi user. Setelah mengubah, pastikan bagian README "Migrasi Excel -> Google Sheets" masih akurat (langkah setup, Script Property, field config); perbarui bila diperlukan. Ingatkan user bahwa Apps Script perlu redeploy ("New deployment") agar perubahan aktif.
```

- [ ] **Step 4: Verify `.gitignore` covers the cache**

Run: `Select-String -Path ".gitignore" -Pattern "^data/" | Select-Object -First 1`
Expected: match `data/` present (already covers `data/groups-cache.json`). No change needed.

- [ ] **Step 5: Commit**

```bash
git add README.md AGENTS.md
git commit -m "docs: add Google Sheets backend setup guide and Apps Script maintenance rule"
```

---

## Self-Review

**Spec coverage:** Spec §9 (config) → Task 1; §16-row-level (xlsx-backup) → Task 2; §8 (Apps Script) → Task 3; §7 (cache) + §6 (sync flow) + §17 (SheetsRegistry tests) → Task 4; §10 (factory + backendLabel) → Task 5; §11 (handler strings) → Task 6 (+ help.js gap from spec closed here); §12 (!migrate) → Task 7; §13-15 (README/AGENTS/gitignore) → Task 8. Architecture §5 (SQLite untouched) honored — no db changes anywhere.

**Placeholder scan:** All code steps contain full implementation; no TBD/TODO/later. README "TODO" references are intentional replacements of the existing file's text.

**Type consistency:** `syncGroups` returns `{added, updated, inactive, backupError}` (Task 4) and Task 6 reads `r.backupError`. `migrate(rows)->{count}` (Task 4) used by Task 7. `backendLabel(config)` (Task 5) used in Task 6. Cache row shape `{group_id,group_name,tag,status,member_count,last_synced}` consistent across Task 2 (xlsx), Task 4 (cache), Task 3 (.gs).
