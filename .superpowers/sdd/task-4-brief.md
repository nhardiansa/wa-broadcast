## Task 4: `SheetsRegistry`

**Files:**
- Create: `src/registry/sheets.js`
- Test: `test/registry.test.js`

**Interfaces:**
- Consumes: `GroupRegistry` from `src/registry/interface.js`; `writeXlsxBackup` from `src/registry/xlsx-backup.js` (Task 2); global `fetch`.
- Produces: `class SheetsRegistry extends GroupRegistry` with `constructor({ webappUrl, secret, cacheFile, backupFile })`, overridable `_post(action, payload)`, and methods `syncGroups(groups) -> {added, updated, inactive, backupError?}`, `getGroupsByTag(tag) -> [{id,name,tag,memberCount}]`, `getAllTags() -> {tag:count}`, plus `migrate(rows) -> {count}` (used by Task 7). Cache file format `{synced_at, rows:[{group_id,group_name,tag,status,member_count,last_synced}]}`.

- [ ] **Step 1: Write failing tests**

Append to `test/registry.test.js`:

```js
const { SheetsRegistry } = require('../src/registry/sheets');

function makeRegistry(overrides = {}) {
  const reg = new SheetsRegistry({
    webappUrl: 'https://script.google.com/macros/s/AKfy/exec',
    secret: 's'.repeat(20),
    cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')), 'cache.json'),
    backupFile: null,
    ...overrides
  });
  return reg;
}

function fakePost(responder) {
  return (action, payload) => Promise.resolve(responder(action, payload));
}

const SYNC_OK = { ok: true, added: 1, updated: 2, inactive: 1, rows: [
  { group_id: 'g1@g.us', group_name: 'Grup Satu', tag: 'ai,webinar', status: 'active', member_count: 10, last_synced: '2026-08-13T00:00:00.000Z' },
  { group_id: 'g2@g.us', group_name: 'Grup Dua', tag: '', status: 'inactive', member_count: 5, last_synced: '2026-08-13T00:00:00.000Z' }
]};

test('SheetsRegistry.syncGroups posts sync action and writes cache', async () => {
  const reg = makeRegistry();
  reg._post = fakePost((action, payload) => {
    assert.strictEqual(action, 'sync');
    assert.strictEqual(payload.secret, reg.secret);
    assert.strictEqual(payload.groups.length, 2);
    return SYNC_OK;
  });
  const r = await reg.syncGroups([{ id: 'g1@g.us', name: 'A', memberCount: 1 }, { id: 'g2@g.us', name: 'B', memberCount: 2 }]);
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.updated, 2);
  assert.strictEqual(r.inactive, 1);
  assert.strictEqual(r.backupError, undefined);
  const cache = JSON.parse(fs.readFileSync(reg.cacheFile, 'utf8'));
  assert.strictEqual(cache.rows.length, 2);
  assert.strictEqual(cache.rows[0].tag, 'ai,webinar');
});

test('SheetsRegistry.syncGroups does not update cache when sheets returns ok:false', async () => {
  const reg = makeRegistry();
  fs.writeFileSync(reg.cacheFile, JSON.stringify({ synced_at: 'old', rows: [{ group_id: 'keep', group_name: 'K', tag: 'x', status: 'active', member_count: 1 }] }));
  reg._post = fakePost(() => ({ ok: false, error: 'unauthorized' }));
  await assert.rejects(() => reg.syncGroups([{ id: 'g1@g.us', name: 'A', memberCount: 1 }]), /unauthorized/);
  const cache = JSON.parse(fs.readFileSync(reg.cacheFile, 'utf8'));
  assert.strictEqual(cache.rows[0].group_id, 'keep');
});

test('SheetsRegistry.syncGroups backup failure is non-fatal', async () => {
  const reg = require('../src/registry/sheets');
  const errFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')), 'locked.xlsx');
  fs.mkdirSync(errFile, { recursive: true }); // dir where a file is expected -> write throws
  const inst = new SheetsRegistry({
    webappUrl: 'u', secret: 's'.repeat(20),
    cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')), 'cache.json'),
    backupFile: errFile
  });
  inst._post = fakePost(() => SYNC_OK);
  const r = await inst.syncGroups([{ id: 'g1@g.us', name: 'A', memberCount: 1 }]);
  assert.strictEqual(r.added, 1);
  assert.ok(r.backupError);
});

test('SheetsRegistry.getGroupsByTag reads cache and filters active + tag', async () => {
  const reg = makeRegistry();
  fs.writeFileSync(reg.cacheFile, JSON.stringify({ synced_at: 'x', rows: SYNC_OK.rows }));
  let called = false;
  reg._post = fakePost(() => { called = true; return SYNC_OK; });
  const res = await reg.getGroupsByTag('ai');
  assert.strictEqual(called, false);
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].id, 'g1@g.us');
  assert.strictEqual(res[0].name, 'Grup Satu');
  assert.strictEqual(res[0].memberCount, 10);
});

test('SheetsRegistry.getAllTags reads cache', async () => {
  const reg = makeRegistry();
  fs.writeFileSync(reg.cacheFile, JSON.stringify({ synced_at: 'x', rows: SYNC_OK.rows }));
  const tags = await reg.getAllTags();
  assert.strictEqual(tags.ai, 1);
  assert.strictEqual(tags.webinar, 1);
});

test('SheetsRegistry.getGroupsByTag returns [] when cache missing', async () => {
  const reg = makeRegistry({ cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')), 'nope.json') });
  const res = await reg.getGroupsByTag('ai');
  assert.deepStrictEqual(res, []);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- test/registry.test.js`
Expected: new SheetsRegistry tests FAIL ("Cannot find module '../src/registry/sheets'"); existing registry tests pass.

- [ ] **Step 3: Implement `src/registry/sheets.js`**

```js
const fs = require('fs');
const path = require('path');
const { GroupRegistry } = require('./interface');
const { writeXlsxBackup } = require('./xlsx-backup');

const TIMEOUT_MS = 30000;

function parseTags(raw) {
  return String(raw || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

class SheetsRegistry extends GroupRegistry {
  constructor({ webappUrl, secret, cacheFile, backupFile = null }) {
    super();
    this.webappUrl = webappUrl;
    this.secret = secret;
    this.cacheFile = cacheFile;
    this.backupFile = backupFile;
  }

  async _post(action, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(this.webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
        signal: controller.signal
      });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  _readCache() {
    if (!fs.existsSync(this.cacheFile)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      return Array.isArray(parsed.rows) ? parsed.rows : [];
    } catch {
      return [];
    }
  }

  _writeCache(rows) {
    const dir = path.dirname(this.cacheFile);
    fs.mkdirSync(dir, { recursive: true });
    const data = { synced_at: new Date().toISOString(), rows };
    fs.writeFileSync(this.cacheFile, JSON.stringify(data, null, 2));
  }

  async syncGroups(groups) {
    const res = await this._post('sync', { secret: this.secret, groups });
    if (!res || !res.ok) {
      throw new Error(`Google Sheets sync failed: ${(res && res.error) || 'unknown error'}`);
    }
    const rows = (res && res.rows) || [];
    this._writeCache(rows);
    let backupError = null;
    if (this.backupFile) {
      try {
        await writeXlsxBackup(this.backupFile, rows);
      } catch (err) {
        backupError = err.message;
      }
    }
    return {
      added: (res && res.added) || 0,
      updated: (res && res.updated) || 0,
      inactive: (res && res.inactive) || 0,
      backupError
    };
  }

  async migrate(rows) {
    const res = await this._post('migrate', { secret: this.secret, rows });
    if (!res || !res.ok) {
      throw new Error(`Google Sheets migrate failed: ${(res && res.error) || 'unknown error'}`);
    }
    const out = (res && res.rows) || [];
    this._writeCache(out);
    if (this.backupFile) {
      await writeXlsxBackup(this.backupFile, out);
    }
    return { count: out.length };
  }

  async getGroupsByTag(tag) {
    const want = String(tag).trim().toLowerCase();
    const rows = this._readCache();
    return rows
      .filter(r => r.status === 'active')
      .filter(r => parseTags(r.tag).includes(want))
      .map(r => ({ id: r.group_id, name: r.group_name, tag: r.tag, memberCount: r.member_count }));
  }

  async getAllTags() {
    const rows = this._readCache();
    const counts = {};
    for (const r of rows) {
      if (r.status !== 'active') continue;
      for (const t of parseTags(r.tag)) counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }
}

module.exports = { SheetsRegistry };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- test/registry.test.js`
Expected: SheetsRegistry tests PASS; existing ExcelRegistry tests still PASS.

- [ ] **Step 5: Commit**

```bash
git add src/registry/sheets.js test/registry.test.js
git commit -m "feat: add SheetsRegistry with offline JSON cache and xlsx backup"
```

---

