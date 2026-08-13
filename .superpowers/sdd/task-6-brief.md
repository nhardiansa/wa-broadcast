## Task 6: Backend-aware handler messages

**Files:**
- Modify: `src/commands/sync.js`
- Modify: `src/commands/broadcast.js`
- Modify: `src/commands/help.js`
- Test: none new (behavior verified by code review; message-content assertions are brittle)

**Interfaces:**
- Consumes: `backendLabel(config)` (Task 5); `syncGroups` now may return `backupError` (Task 4).
- Produces: user-facing strings use the current backend label; backup xlsx failure surfaces as a warning line. `handleSync` now accepts `config` from context (already passed by `index.js:48`).

- [ ] **Step 1: Rewrite `src/commands/sync.js`**

```js
const { sleep } = require('../broadcast/engine');
const { backendLabel } = require('../registry');

async function handleSync({ sock, registry, msg, reply, config }) {
  let groupsMeta;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      groupsMeta = await sock.groupFetchAllParticipating();
      break;
    } catch (err) {
      if (attempt === 3) {
        await reply(`Gagal mengambil daftar grup: ${err.message}. Coba lagi.`);
        return;
      }
      await sleep(3000);
    }
  }

  const groups = Object.entries(groupsMeta || {}).map(([jid, meta]) => ({
    id: jid,
    name: meta.subject || jid,
    memberCount: (meta.participants && meta.participants.length) || 0
  }));

  const label = backendLabel(config);
  const hint = label === 'Excel'
    ? 'Pastikan file groups.xlsx tidak terbuka di Excel.'
    : 'Cek URL webhook, secret, dan koneksi internet.';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await registry.syncGroups(groups);
      let text = `Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groups.length} grup.`;
      if (r.backupError) {
        text += `\nBackup Excel gagal: ${r.backupError}`;
      }
      await reply(text);
      return;
    } catch (err) {
      if (attempt === 3) {
        await reply(`Gagal sync ke ${label}: ${err.message}. ${hint}`);
        return;
      }
      await sleep(2000);
    }
  }
}

module.exports = { handleSync };
```

- [ ] **Step 2: Edit `src/commands/broadcast.js` empty-tag message**

In `src/commands/broadcast.js`, add the import at the top and change the empty-tag reply:

```js
const { backendLabel } = require('../registry');
```

Replace line 42 (`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di Excel.`):

```js
    await reply(`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di ${backendLabel(config)}.`);
```

- [ ] **Step 3: Edit `src/commands/help.js`**

Import `backendLabel`, accept `config` in both handlers, and make the two "Excel" lines backend-aware:

```js
const { backendLabel } = require('../registry');
```

In `handleHelp({ reply, config })`, replace the `!sync` help line:

```js
  `!sync — Tarik semua grup terbaru ke ${backendLabel(config)}`,
```

In `handleGroupTags({ registry, reply, config })`, replace the empty-tags line:

```js
    await reply(`Belum ada tag. Jalankan !sync lalu isi kolom tag di ${backendLabel(config)}.`);
```

- [ ] **Step 4: Run full test suite (no regressions)**

Run: `npm test`
Expected: all tests pass (handlers are wired via context; no new handler tests asserted).

- [ ] **Step 5: Commit**

```bash
git add src/commands/sync.js src/commands/broadcast.js src/commands/help.js
git commit -m "feat: make sync/broadcast/help messages backend-aware"
```

---

