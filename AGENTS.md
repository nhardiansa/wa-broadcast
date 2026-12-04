# Project Conventions

## Commit rule

Jangan menjalankan `git commit` kecuali user secara eksplisit meminta commit. Instruksi commit hanya berlaku untuk perubahan yang diminta saat itu; pekerjaan lanjutan setelahnya tidak ikut di-commit tanpa perintah baru.

## Feature documentation workflow

- Setiap fitur yang dikerjakan dicatat di `.docs/phase-1/`: `PRD.md` untuk kebutuhan dan perilaku, `DESIGN.md` untuk keputusan teknis, `TASKS.md` untuk checklist dan status.
- Spesifikasi ditulis dan disetujui di PRD/DESIGN sebelum implementasi dimulai.
- Saat mulai dan menyelesaikan butir di `TASKS.md`, perbarui checklist beserta catatan keputusan dan tanggalnya.
- Dokumentasi baseline tidak ditulis ulang tanpa keputusan perubahan yang tercatat.

## Apps Script maintenance rule

Sebelum mengubah `src/registry/sheets-appsscript.gs`, mintakan konfirmasi user. Setelah mengubah, pastikan bagian README "Migrasi Excel -> Google Sheets" masih akurat (langkah setup, Script Property, field config); perbarui bila diperlukan. Ingatkan user bahwa Apps Script perlu redeploy ("New deployment") agar perubahan aktif.
