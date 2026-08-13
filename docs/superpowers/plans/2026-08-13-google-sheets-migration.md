# Google Sheets Registry Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the group registry source-of-truth from local Excel to Google Sheets via an Apps Script Web App, keeping an offline JSON cache for broadcasts and a read-only xlsx backup, without changing bot commands or the SQLite broadcast queue.

**Architecture:** `SheetsRegistry` implements the existing `GroupRegistry` interface. `!sync` POSTs the WhatsApp roster to an Apps Script Web App which does a row-level merge in the Sheet (preserving user columns), then writes the merged rows to a local JSON cache and (optionally) a flat overwrite xlsx backup. `getGroupsByTag` / `getAllTags` read the JSON cache so broadcasts work offline. No new node dependencies (`fetch` is global in Node 18+).

**Tech Stack:** Node.js 18+ (`node:test` + `node:assert`), global `fetch` (undici), exceljs (existing), Google Apps Script (`.gs` reference file, not executed by tests). CommonJS modules.

## Global Constraints

- Node.js >= 18 with built-in `node:test`; all unit tests via `node:test`.
- `"type": "commonjs"` — use `require`/`module.exports`.
- Run tests with: `npm test` (from project root). Existing suite has 81 passing tests and must stay green.
- No code comments unless explicitly requested.
- No emojis in source files (use plain text markers in user replies, e.g. prefix `Backup Excel gagal:`).
- All user-facing bot replies in Indonesian.
- Secrets/runtime gitignored: `config.json`, `data/`, `auth_info_baileys/`. `data/` already covers `data/groups-cache.json`.
- Commit style: `feat:` / `test:` / `docs:` / `chore:`.
- Dependency injection: registry gets `fetch`-like behavior via overridable `_post` method; no mock library.
- Apps Script `.gs` is a reference file shipped in the repo only — never executed by `npm test`.

## File Structure (created/modified across tasks)

```
wa-broadcast/
├── src/
│   ├── config.js                  # add sheets-backend validation (Task 1)
│   ├── registry/
│   │   ├── index.js               # add 'sheets' case + backendLabel helper (Task 5)
│   │   ├── xlsx-backup.js         # NEW: writeXlsxBackup pure helper (Task 2)
│   │   ├── sheets.js              # NEW: SheetsRegistry (Task 4)
│   │   └── sheets-appsscript.gs   # NEW: Apps Script source (reference, Task 3)
│   └── commands/
│       ├── sync.js                # backend-aware messages + backupError (Task 6)
│       ├── broadcast.js           # backend-aware empty-tag message (Task 6)
│       ├── help.js                # backend-aware lines (Task 6)
│       ├── migrate.js             # NEW: !migrate handler (Task 7)
│       └── parser.js              # add '!migrate' to COMMANDS (Task 7)
├── index.js                       # wire !migrate dispatch (Task 7)
├── test/
│   ├── config.test.js             # add sheets validation tests (Task 1)
│   ├── xlsx-backup.test.js        # NEW (Task 2)
│   ├── registry.test.js           # add SheetsRegistry + factory tests (Tasks 4,5)
│   ├── parser.test.js             # add !migrate recognition test (Task 7)
│   └── migrate.test.js            # NEW (Task 7)
├── config.example.json            # add sheets fields (Task 1)
├── AGENTS.md                      # NEW: Apps Script maintenance rule (Task 8)
└── README.md                      # replace Sheets TODO with full guide (Task 8)
```

---

## Task 1: Config validation for `sheets` backend

**Files:**
- Modify: `src/config.js`
- Modify: `config.example.json`
- Test: `test/config.test.js`

**Interfaces:**
- Consumes: existing `loadConfig(configPath)` shape; existing fields `owner_number`, `registry_backend`, `groups_file`, `delay_min_sec`, `delay_max_sec`, `db_path`, `media_dir`.
- Produces: `loadConfig` now additionally enforces, when `registry_backend==='sheets'`, required non-empty `sheets_webapp_url`, `sheets_secret` (>= 16 chars), and `groups_cache_file`. `groups_file` remains optional for `sheets` (backup path). `config.example.json` gains the three `sheets_*` fields (empty placeholders).

- [ ] **Step 1: Add failing config tests**

Append to `test/config.test.js`:

```js
const SHEETS_BASE = {
  owner_number: '6281@c.us', registry_backend: 'sheets',
  sheets_webapp_url: 'https://script.google.com/macros/s/AKfy/exec', sheets_secret: 'x'.repeat(20),
  groups_cache_file: 'data/groups-cache.json',
  delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
};

test('loadConfig accepts sheets backend with required fields', () => {
  const cfg = loadConfig(writeCfg({ ...SHEETS_BASE }));
  assert.strictEqual(cfg.registry_backend, 'sheets');
  assert.strictEqual(cfg.sheets_webapp_url, SHEETS_BASE.sheets_webapp_url);
});

test('loadConfig throws when sheets missing sheets_webapp_url', () => {
  const { sheets_webapp_url, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /sheets_webapp_url/);
});

test('loadConfig throws when sheets missing sheets_secret', () => {
  const { sheets_secret, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /sheets_secret/);
});

test('loadConfig throws when sheets_secret too short', () => {
  assert.throws(() => loadConfig(writeCfg({ ...SHEETS_BASE, sheets_secret: 'short' })), /sheets_secret/);
});

test('loadConfig throws when sheets missing groups_cache_file', () => {
  const { groups_cache_file, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /groups_cache_file/);
});

test('loadConfig accepts sheets without groups_file (no backup)', () => {
  const cfg = loadConfig(writeCfg(SHEETS_BASE));
  assert.strictEqual(cfg.groups_file, undefined);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: the six new sheets tests FAIL with "missing required field" or the like; existing 81 pass.

- [ ] **Step 3: Implement validation in `src/config.js`**

Rewrite `src/config.js`:

```js
const fs = require('fs');

const REQUIRED = ['owner_number', 'registry_backend', 'delay_min_sec', 'delay_max_sec', 'db_path', 'media_dir'];
const BACKENDS = ['excel', 'sheets'];

function loadConfig(configPath) {
  const raw = fs.readFileSync(configPath, 'utf8');
  const cfg = JSON.parse(raw);
  for (const k of REQUIRED) {
    if (cfg[k] === undefined) throw new Error(`config.json missing required field: ${k}`);
  }
  if (!BACKENDS.includes(cfg.registry_backend)) {
    throw new Error('config.registry_backend must be "excel" or "sheets"');
  }
  if (cfg.delay_min_sec < 0 || cfg.delay_max_sec < cfg.delay_min_sec) {
    throw new Error('config delay_min_sec/max invalid');
  }
  if (cfg.registry_backend === 'excel' && !cfg.groups_file) {
    throw new Error('config.groups_file required for excel backend');
  }
  if (cfg.registry_backend === 'sheets') {
    if (!cfg.sheets_webapp_url) throw new Error('config.sheets_webapp_url required for sheets backend');
    if (!cfg.sheets_secret) throw new Error('config.sheets_secret required for sheets backend');
    if (typeof cfg.sheets_secret !== 'string' || cfg.sheets_secret.length < 16) {
      throw new Error('config.sheets_secret must be at least 16 chars');
    }
    if (!cfg.groups_cache_file) throw new Error('config.groups_cache_file required for sheets backend');
  }
  return cfg;
}

module.exports = { loadConfig };
```

- [ ] **Step 4: Update `config.example.json`**

Replace `config.example.json`:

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

- [ ] **Step 5: Run full test suite to verify pass**

Run: `npm test`
Expected: 87 tests pass (81 existing + 6 new).

- [ ] **Step 6: Commit**

```bash
git add src/config.js config.example.json test/config.test.js
git commit -m "feat: validate sheets registry backend config fields"
```

---

## Task 2: `writeXlsxBackup` helper

**Files:**
- Create: `src/registry/xlsx-backup.js`
- Test: `test/xlsx-backup.test.js`

**Interfaces:**
- Consumes: `rows` array of `{ group_id, group_name, tag, status, member_count, last_synced }`.
- Produces: `writeXlsxBackup(filePath, rows)` async — writes a flat-overwrite xlsx (sheet `Groups`, headers row 1). Throws on write failure (e.g. locked file). Consumed by Task 4 (`SheetsRegistry`) and Task 7 (`migrate`).

- [ ] **Step 1: Write failing test**

Create `test/xlsx-backup.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const ExcelJS = require('exceljs');
const { writeXlsxBackup, SHEET_NAME, HEADERS } = require('../src/registry/xlsx-backup');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-'));
  return path.join(dir, 'backup.xlsx');
}

const ROWS = [
  { group_id: 'g1@g.us', group_name: 'Grup Satu', tag: 'ai,webinar', status: 'active', member_count: 10, last_synced: '2026-08-13T00:00:00.000Z' },
  { group_id: 'g2@g.us', group_name: 'Grup Dua', tag: '', status: 'inactive', member_count: 5, last_synced: '2026-08-13T00:00:00.000Z' }
];

test('writeXlsxBackup creates file with header and rows', async () => {
  const f = tmpFile();
  await writeXlsxBackup(f, ROWS);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  assert.ok(ws);
  for (let i = 0; i < HEADERS.length; i++) {
    assert.strictEqual(ws.getRow(1).getCell(i + 1).value, HEADERS[i]);
  }
  assert.strictEqual(ws.getRow(2).getCell(1).value, 'g1@g.us');
  assert.strictEqual(ws.getRow(2).getCell(3).value, 'ai,webinar');
  assert.strictEqual(ws.getRow(3).getCell(1).value, 'g2@g.us');
});

test('writeXlsxBackup overwrites existing file flat (read-only semantics)', async () => {
  const f = tmpFile();
  await writeXlsxBackup(f, [
    { group_id: 'g1@g.us', group_name: 'Old', tag: 'manual-edit', status: 'active', member_count: 1, last_synced: 'x' }
  ]);
  await writeXlsxBackup(f, ROWS);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  assert.strictEqual(ws.getRow(2).getCell(3).value, 'ai,webinar');
  assert.strictEqual(ws.actualRowCount, 3);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- test/xlsx-backup.test.js`
Expected: FAIL with "Cannot find module '../src/registry/xlsx-backup'".

- [ ] **Step 3: Implement `src/registry/xlsx-backup.js`**

```js
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');

const SHEET_NAME = 'Groups';
const HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];

async function writeXlsxBackup(filePath, rows) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(SHEET_NAME);
  ws.addRow(HEADERS);
  const now = new Date().toISOString();
  for (const r of rows) {
    ws.addRow([
      r.group_id,
      r.group_name || '',
      r.tag || '',
      r.status || '',
      r.member_count || 0,
      r.last_synced || now
    ]);
  }
  await wb.xlsx.writeFile(filePath);
}

module.exports = { writeXlsxBackup, SHEET_NAME, HEADERS };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- test/xlsx-backup.test.js`
Expected: 2 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/registry/xlsx-backup.js test/xlsx-backup.test.js
git commit -m "feat: add flat-overwrite xlsx backup helper"
```

---

## Task 3: Apps Script Web App source

**Files:**
- Create: `src/registry/sheets-appsscript.gs`

**Interfaces:**
- Produces: reference Apps Script implementing a single `doPost` with `action` routes `sync`, `read`, `migrate`, plus a secret gate. Posted JSON bodies match what `SheetsRegistry` sends (Task 4): sync `{secret, groups:[{id,name,memberCount}]}`, read `{secret}`, migrate `{secret, rows:[{group_id,group_name,tag,status,member_count}]}`. Returns `{ok, ...}` objects. Not executed by `npm test`; user pastes into Script Editor and sets Script Property `SECRET`.

- [ ] **Step 1: Write `src/registry/sheets-appsscript.gs`**

```js
var SHEET_NAME = 'Groups';
var HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return jsonResponse({ ok: false, error: 'bad json' }); }
  var secret = String(body.secret || '');
  var expected = PropertiesService.getScriptProperties().getProperty('SECRET') || '';
  if (!expected || secret !== expected) return jsonResponse({ ok: false, error: 'unauthorized' });

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var action = body.action || 'read';
  if (action === 'sync') return handleSync(ss, body);
  if (action === 'migrate') return handleMigrate(ss, body);
  return handleRead(ss);
}

function getSheet_(ss) {
  var ws = ss.getSheetByName(SHEET_NAME);
  if (!ws) { ws = ss.insertSheet(SHEET_NAME); ws.appendRow(HEADERS); }
  return ws;
}

function readRows_(ss) {
  var ws = getSheet_(ss);
  var lastRow = ws.getLastRow();
  if (lastRow < 2) return [];
  var values = ws.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (!v[0]) continue;
    rows.push({
      group_id: String(v[0]),
      group_name: String(v[1] || ''),
      tag: String(v[2] || ''),
      status: String(v[3] || ''),
      member_count: Number(v[4]) || 0,
      last_synced: String(v[5] || '')
    });
  }
  return rows;
}

function writeRows_(ss, rows) {
  var ws = getSheet_(ss);
  ws.clearContents();
  ws.appendRow(HEADERS);
  var values = rows.map(function (r) {
    return [String(r.group_id), String(r.group_name || ''), String(r.tag || ''), String(r.status || ''), Number(r.member_count) || 0, String(r.last_synced || '')];
  });
  if (values.length) ws.getRange(2, 1, values.length, HEADERS.length).setValues(values);
}

function handleRead(ss) {
  return jsonResponse({ ok: true, rows: readRows_(ss) });
}

function handleSync(ss, body) {
  var groups = body.groups || [];
  var existing = readRows_(ss);
  var byId = {};
  for (var i = 0; i < existing.length; i++) byId[existing[i].group_id] = existing[i];
  var want = {};
  for (var g = 0; g < groups.length; g++) want[String(groups[g].id)] = groups[g];
  var now = new Date().toISOString();
  var added = 0, updated = 0, inactive = 0;
  var result = [];
  for (var id in byId) {
    var r = byId[id];
    if (want[id]) {
      var g2 = want[id];
      var nameChanged = r.group_name !== String(g2.name);
      r.group_name = String(g2.name);
      r.status = 'active';
      r.member_count = Number(g2.memberCount) || 0;
      r.last_synced = now;
      if (nameChanged) updated++;
    } else {
      if (r.status === 'active') inactive++;
      r.status = 'inactive';
      r.last_synced = now;
    }
    result.push(r);
  }
  for (var id2 in want) {
    if (byId[id2]) continue;
    var g3 = want[id2];
    result.push({ group_id: String(g3.id), group_name: String(g3.name), tag: '', status: 'active', member_count: Number(g3.memberCount) || 0, last_synced: now });
    added++;
  }
  writeRows_(ss, result);
  return jsonResponse({ ok: true, added: added, updated: updated, inactive: inactive, rows: result });
}

function handleMigrate(ss, body) {
  var rows = body.rows || [];
  var existing = readRows_(ss);
  var byId = {};
  for (var i = 0; i < existing.length; i++) byId[existing[i].group_id] = existing[i];
  var now = new Date().toISOString();
  for (var j = 0; j < rows.length; j++) {
    var r = rows[j];
    if (byId[r.group_id]) {
      var e = byId[r.group_id];
      if (r.tag) e.tag = String(r.tag);
      if (r.group_name) e.group_name = String(r.group_name);
      e.last_synced = now;
    } else {
      byId[r.group_id] = { group_id: String(r.group_id), group_name: String(r.group_name || ''), tag: String(r.tag || ''), status: String(r.status || 'active'), member_count: Number(r.member_count) || 0, last_synced: now };
    }
  }
  var result = [];
  for (var id in byId) result.push(byId[id]);
  writeRows_(ss, result);
  return jsonResponse({ ok: true, count: result.length, rows: result });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
```

- [ ] **Step 2: Sanity-check syntax (no node execution)**

Run: `node --check src/registry/sheets-appsscript.gs` does NOT apply (`.gs`).
Instead verify the file exists and is valid-ish:
Run: `Get-Content src/registry/sheets-appsscript.gs | Measure-Object -Line`
Expected: file exists with > 0 lines (no automated test — it is a reference artifact deployed by the user).

- [ ] **Step 3: Commit**

```bash
git add src/registry/sheets-appsscript.gs
git commit -m "feat: add Apps Script web app source for sheets registry"
```

---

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

## Task 5: Factory `'sheets'` case + `backendLabel`

**Files:**
- Modify: `src/registry/index.js`
- Test: `test/registry.test.js`

**Interfaces:**
- Consumes: `SheetsRegistry` (Task 4).
- Produces: `createRegistry(config)` returns `SheetsRegistry` for `registry_backend==='sheets'` (injecting `backupFile: config.groups_file || null`); `backendLabel(config) -> 'Excel' | 'Google Sheets'`. Consumed by Task 6 handlers.

- [ ] **Step 1: Add failing tests**

Append to `test/registry.test.js`:

```js
const { backendLabel } = require('../src/registry');

test('createRegistry returns SheetsRegistry for sheets backend', () => {
  const reg = createRegistry({
    registry_backend: 'sheets',
    sheets_webapp_url: 'u', sheets_secret: 's'.repeat(20), groups_cache_file: 'c.json'
  });
  assert.ok(reg instanceof SheetsRegistry);
});

test('createRegistry passes backupFile from groups_file', () => {
  const reg = createRegistry({
    registry_backend: 'sheets',
    sheets_webapp_url: 'u', sheets_secret: 's'.repeat(20), groups_cache_file: 'c.json', groups_file: 'data/groups.xlsx'
  });
  assert.strictEqual(reg.backupFile, 'data/groups.xlsx');
});

test('createRegistry sets backupFile null when groups_file missing', () => {
  const reg = createRegistry({
    registry_backend: 'sheets', sheets_webapp_url: 'u', sheets_secret: 's'.repeat(20), groups_cache_file: 'c.json'
  });
  assert.strictEqual(reg.backupFile, null);
});

test('backendLabel returns Excel for excel and Google Sheets for sheets', () => {
  assert.strictEqual(backendLabel({ registry_backend: 'excel' }), 'Excel');
  assert.strictEqual(backendLabel({ registry_backend: 'sheets' }), 'Google Sheets');
});
```

Note: place the `const { backendLabel } = require('../src/registry');` line after the existing `createRegistry` require at the top of the test file to reuse it.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- test/registry.test.js`
Expected: new factory/backendLabel tests FAIL (backendLabel not exported, sheets still throws).

- [ ] **Step 3: Rewrite `src/registry/index.js`**

```js
const { ExcelRegistry } = require('./excel');
const { SheetsRegistry } = require('./sheets');

function createRegistry(config) {
  switch (config.registry_backend) {
    case 'excel':
      return new ExcelRegistry(config.groups_file);
    case 'sheets':
      return new SheetsRegistry({
        webappUrl: config.sheets_webapp_url,
        secret: config.sheets_secret,
        cacheFile: config.groups_cache_file,
        backupFile: config.groups_file || null
      });
    default:
      throw new Error(`Unknown registry_backend: ${config.registry_backend}`);
  }
}

function backendLabel(config) {
  return config.registry_backend === 'sheets' ? 'Google Sheets' : 'Excel';
}

module.exports = { createRegistry, backendLabel };
```

- [ ] **Step 4: Run full test suite**

Run: `npm test`
Expected: all tests pass (registry + config + rest).

- [ ] **Step 5: Commit**

```bash
git add src/registry/index.js test/registry.test.js
git commit -m "feat: wire sheets registry backend and add backendLabel helper"
```

---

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

## Task 7: `!migrate` command (Fase 2)

**Files:**
- Create: `src/commands/migrate.js`
- Modify: `src/commands/parser.js`
- Modify: `src/index.js`
- Test: `test/migrate.test.js`, `test/parser.test.js`

**Interfaces:**
- Consumes: `registry.migrate(rows)` (Task 4) — only present on `SheetsRegistry`; `config.groups_file` (old xlsx path).
- Produces: `migrate.js` exports `handleMigrate({ registry, config, reply })`. Reads old xlsx rows via exceljs, calls `registry.migrate(rows)`, replies count and prompts `!sync`. Parser recognizes `!migrate`. `index.js` dispatches `!migrate`.

- [ ] **Step 1: Add failing tests**

Create `test/migrate.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const ExcelJS = require('exceljs');
const { SheetsRegistry } = require('../src/registry/sheets');
const { handleMigrate } = require('../src/commands/migrate');

test('handleMigrate reads old xlsx and calls registry.migrate', async () => {
  const ws = new ExcelJS.Workbook();
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mig-')), 'old.xlsx');
  const sheet = ws.addWorksheet('Groups');
  sheet.addRow(['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced']);
  sheet.addRow(['g1@g.us', 'Grup Satu', 'ai,webinar', 'active', 10, '']);
  await ws.xlsx.writeFile(f);

  const reg = new SheetsRegistry({ webappUrl: 'u', secret: 's'.repeat(20), cacheFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mig-')), 'c.json') });
  reg._post = async (action, payload) => {
    assert.strictEqual(action, 'migrate');
    assert.strictEqual(payload.rows.length, 1);
    assert.strictEqual(payload.rows[0].tag, 'ai,webinar');
    return { ok: true, count: 1, rows: payload.rows };
  };
  const replies = [];
  await handleMigrate({ registry: reg, config: { groups_file: f }, reply: async (t) => replies.push(t) });
  assert.strictEqual(replies.length, 1);
  assert.match(replies[0], /Migrasi selesai: 1 grup/);
});

test('handleMigrate rejects when registry lacks migrate (not sheets)', async () => {
  const replies = [];
  await handleMigrate({ registry: {}, config: {}, reply: async (t) => replies.push(t) });
  assert.match(replies[0], /sheets/);
});
```

Append to `test/parser.test.js`:

```js
test('parseCommand recognizes !migrate', () => {
  assert.deepStrictEqual(parseCommand('!migrate'), { command: '!migrate', args: '' });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- test/migrate.test.js test/parser.test.js`
Expected: migrate tests FAIL ("Cannot find module '../src/commands/migrate'"); parser test FAIL (`!migrate` unrecognized).

- [ ] **Step 3: Implement `src/commands/migrate.js`**

```js
const ExcelJS = require('exceljs');
const fs = require('fs');

async function readOldXlsx(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.getWorksheet('Groups');
  if (!ws) return [];
  const colMap = {};
  ws.getRow(1).eachCell((cell, colNumber) => { colMap[cell.value] = colNumber; });
  if (!colMap.group_id) return [];
  const rows = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const gid = row.getCell(colMap.group_id).value;
    if (!gid) continue;
    rows.push({
      group_id: String(gid),
      group_name: String(row.getCell(colMap.group_name).value || ''),
      tag: String(row.getCell(colMap.tag).value || ''),
      status: String(row.getCell(colMap.status).value || 'active'),
      member_count: Number(row.getCell(colMap.member_count).value) || 0
    });
  }
  return rows;
}

async function handleMigrate({ registry, config, reply }) {
  if (typeof registry.migrate !== 'function') {
    await reply('!migrate hanya berlaku saat registry_backend "sheets".');
    return;
  }
  const xlsxPath = config.groups_file;
  if (!xlsxPath) {
    await reply('config.groups_file tidak diset; tidak ada file Excel untuk dimigrasi.');
    return;
  }
  const rows = await readOldXlsx(xlsxPath);
  if (!rows.length) {
    await reply('Tidak ada data di file Excel untuk dimigrasi.');
    return;
  }
  const res = await registry.migrate(rows);
  await reply(`Migrasi selesai: ${res.count} grup ditulis ke Google Sheets. Jalankan !sync untuk refresh roster.`);
}

module.exports = { handleMigrate, readOldXlsx };
```

- [ ] **Step 4: Wire parser + dispatch**

Add `'!migrate'` to `COMMANDS` in `src/commands/parser.js`:

```js
const COMMANDS = ['!broadcast', '!cancel', '!abort', '!resume', '!sync', '!yes', '!grouptags', '!migrate', '!help'];
```

Add import and dispatch case to `src/index.js`:

```js
const { handleMigrate } = require('./commands/migrate');
```

Inside the `switch`, add before `case '!help':`:

```js
          case '!migrate':
            await handleMigrate(ctx);
            break;
```

- [ ] **Step 5: Run full test suite**

Run: `npm test`
Expected: all tests pass (migrate + parser new tests included).

- [ ] **Step 6: Commit**

```bash
git add src/commands/migrate.js src/commands/parser.js src/index.js test/migrate.test.js test/parser.test.js
git commit -m "feat: add one-time !migrate command to import old excel tags"
```

---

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
