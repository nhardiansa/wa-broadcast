# WA Broadcast Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local WhatsApp broadcast bot that sends messages to tagged groups via a reply-based command interface, with an Excel group registry and SQLite-backed resumable queue.

**Architecture:** Single Node.js (CommonJS) process running whatsapp-web.js with LocalAuth persistence. Event-driven: incoming messages are parsed and dispatched to command handlers. Broadcasts run as an async loop with per-group state persisted to SQLite (better-sqlite3) so a restart can resume. Group roster is synced from WhatsApp into an Excel file (exceljs) the user tags manually; registry backend is behind a pluggable interface for a future Google Sheets migration.

**Tech Stack:** Node.js 18+ (built-in `node:test` + `node:assert`), whatsapp-web.js, better-sqlite3, exceljs, qrcode-terminal. CommonJS modules.

## Global Constraints

- Node.js >= 18 (running on v24; built-in `node:test` used for all unit tests).
- `"type": "commonjs"` in `package.json` (already set) — use `require`/`module.exports`.
- Run tests with: `node --test test/` (from project root).
- No code comments unless explicitly requested by the user.
- No emojis in source files.
- All user-facing bot replies are in Indonesian (per spec examples).
- Secrets/runtime files are gitignored: `config.json`, `data/`, `.wwebjs_auth/`, `node_modules/`.
- Commit message style: `feat:` / `test:` / `chore:` / `docs:` Conventional Commits.
- Dependency injection: WA-dependent logic receives `client` and dependencies as parameters (no module-level WA imports in testable modules) so unit tests run without Puppeteer.

## File Structure (created/modified across tasks)

```
wa-broadcast/
├── src/
│   ├── config.js              # load + validate config.json (Task 2)
│   ├── auth.js                # isOwner(msg, owner) (Task 5)
│   ├── client.js              # WA client setup + LocalAuth (Task 16)
│   ├── index.js               # entry: wire events, dispatch commands, resume (Task 17)
│   ├── commands/
│   │   ├── parser.js          # parseCommand + parseTagArg (Task 6)
│   │   ├── plans.js           # in-memory PlanStore (Task 7)
│   │   ├── sync.js            # !sync handler (Task 12)
│   │   ├── broadcast.js       # !broadcast !<tag> handler (Task 13)
│   │   ├── confirm.js         # !yes/!cancel/!resume/!abort (Task 14)
│   │   └── help.js            # !help + !grouptags (Task 15)
│   ├── registry/
│   │   ├── interface.js       # GroupRegistry base class (Task 4)
│   │   ├── excel.js           # ExcelRegistry (exceljs) (Task 4)
│   │   └── index.js           # createRegistry(config) factory (Task 4)
│   ├── broadcast/
│   │   ├── engine.js          # runBroadcast orchestration (no WA import) (Task 9)
│   │   ├── sender.js          # sendOne using MessageMedia (WA wrapper) (Task 10)
│   │   └── resume.js          # findInterrupted + notify (Task 11)
│   ├── media.js               # downloadMedia + mediaType (Task 8)
│   └── db/
│       ├── schema.js          # CREATE TABLE statements (Task 3)
│       └── index.js           # better-sqlite3 singleton (Task 3)
├── test/                      # *.test.js files, one per module (per task)
├── data/                      # runtime: groups.xlsx, broadcast.db, media/ (gitignored)
├── .wwebjs_auth/              # WA session (gitignored)
├── config.json                # real config (gitignored)
├── config.example.json        # committed template (Task 1)
├── .gitignore                 # (Task 1)
├── package.json               # deps + test script (Task 1)
└── README.md                  # living doc (Task 18)
```

**Responsibility boundaries:**
- `engine.js` = pure orchestration (DB + delay + sendFn callback). No `whatsapp-web.js` import → fully unit-testable.
- `sender.js` = thin WA wrapper (`MessageMedia.fromFilePath` + `client.sendMessage`). Tested manually/integration.
- `client.js` = WA client construction + LocalAuth. Thin wrapper, no unit test.
- Handlers = receive `{ client, registry, db, config, msg, planStore }` via a context object → testable with fakes.
- `registry/*` = storage backend behind `GroupRegistry` interface → testable with temp files.

---

### Task 1: Project Scaffolding

**Files:**
- Modify: `package.json`
- Create: `.gitignore`, `config.example.json`, `src/` (empty dirs), `test/` (empty dir), `README.md` (skeleton)

**Interfaces:**
- Consumes: n/a (first task)
- Produces: installed npm dependencies (`whatsapp-web.js`, `better-sqlite3`, `exceljs`, `qrcode-terminal`); `npm test` runs `node --test test/`; config template committed.

- [ ] **Step 1: Update `package.json` with deps and test script**

Replace the contents of `package.json` with:

```json
{
  "name": "wa-broadcast",
  "version": "1.0.0",
  "description": "to make broadcast message easier",
  "license": "ISC",
  "author": "nabil",
  "type": "commonjs",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "node --test test/"
  },
  "dependencies": {
    "better-sqlite3": "^11.3.0",
    "exceljs": "^4.4.0",
    "qrcode-terminal": "^0.12.0",
    "whatsapp-web.js": "^1.23.0"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

```
node_modules/
config.json
data/
.wwebjs_auth/
credentials/
```

- [ ] **Step 3: Create `config.example.json`**

```json
{
  "owner_number": "62812xxxxx@c.us",
  "registry_backend": "excel",
  "groups_file": "data/groups.xlsx",
  "delay_min_sec": 30,
  "delay_max_sec": 90,
  "db_path": "data/broadcast.db",
  "media_dir": "data/media"
}
```

- [ ] **Step 4: Create `README.md` skeleton (full content added in Task 18)**

```markdown
# WA Broadcast Bot

Documentation will be completed in Task 18.
```

- [ ] **Step 5: Install dependencies**

Run: `npm install`
Expected: `node_modules/` created; `package-lock.json` created; no errors. If `better-sqlite3` build fails on Windows, install Visual Studio Build Tools or use `npm install better-sqlite3 --build-from-source=false`.

- [ ] **Step 6: Create source directories**

Run: `New-Item -ItemType Directory -Force -Path src,src\commands,src\registry,src\broadcast,src\db,test,data`
Expected: directories exist.

- [ ] **Step 7: Verify `npm test` runs (no tests yet, should pass with 0 tests)**

Run: `npm test`
Expected: exits 0 (node --test reports "tests 0" and passes).

- [ ] **Step 8: Commit**

```bash
git init && git add .gitignore config.example.json package.json package-lock.json README.md
git commit -m "chore: scaffold project with deps and config template"
```

---

### Task 2: Config Module

**Files:**
- Create: `src/config.js`, `test/config.test.js`

**Interfaces:**
- Consumes: `config.json` file on disk.
- Produces: `loadConfig(path)` → validated config object with fields `{ owner_number, registry_backend, groups_file, delay_min_sec, delay_max_sec, db_path, media_dir }`. Throws on missing required fields, invalid backend, or invalid delay range.

- [ ] **Step 1: Write the failing test**

`test/config.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadConfig } = require('../src/config');

function writeCfg(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const p = path.join(dir, 'config.json');
  fs.writeFileSync(p, JSON.stringify(obj));
  return p;
}

test('loadConfig returns parsed config with all fields', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel',
    groups_file: 'data/groups.xlsx', delay_min_sec: 30, delay_max_sec: 90,
    db_path: 'data/broadcast.db', media_dir: 'data/media'
  });
  const cfg = loadConfig(p);
  assert.strictEqual(cfg.owner_number, '6281@c.us');
  assert.strictEqual(cfg.registry_backend, 'excel');
});

test('loadConfig throws on missing required field', () => {
  const p = writeCfg({ owner_number: '6281@c.us' });
  assert.throws(() => loadConfig(p), /missing required field/);
});

test('loadConfig throws on invalid registry_backend', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'csv',
    delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /registry_backend/);
});

test('loadConfig throws when delay_max < delay_min', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel', groups_file: 'g.xlsx',
    delay_min_sec: 90, delay_max_sec: 30, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /delay/);
});

test('loadConfig throws when excel backend missing groups_file', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel',
    delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /groups_file/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/config.test.js`
Expected: FAIL — `Cannot find module '../src/config'`.

- [ ] **Step 3: Write minimal implementation**

`src/config.js`:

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
  return cfg;
}

module.exports = { loadConfig };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/config.test.js`
Expected: PASS — 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/config.js test/config.test.js
git commit -m "feat: add config loader with validation"
```

---

### Task 3: DB Module (SQLite schema + connection)

**Files:**
- Create: `src/db/schema.js`, `src/db/index.js`, `test/db.test.js`

**Interfaces:**
- Consumes: config `db_path`.
- Produces: `getDb(dbPath)` → better-sqlite3 Database (singleton, creates file + dir, WAL mode, schema initialized). `resetDb()` → clears singleton (for tests). `initSchema(db)` → idempotent `CREATE TABLE IF NOT EXISTS` for `broadcasts`, `broadcast_items`, `media_cache`.

- [ ] **Step 1: Write the failing test**

`test/db.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { getDb, resetDb } = require('../src/db');

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-'));
  return path.join(dir, 'test.db');
}

test('getDb creates file and schema', () => {
  resetDb();
  const p = tmpDb();
  const db = getDb(p);
  assert.ok(fs.existsSync(p));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  assert.ok(tables.includes('broadcasts'));
  assert.ok(tables.includes('broadcast_items'));
  assert.ok(tables.includes('media_cache'));
  db.close();
  resetDb();
});

test('getDb returns same singleton for same path', () => {
  resetDb();
  const p = tmpDb();
  const a = getDb(p);
  const b = getDb(p);
  assert.strictEqual(a, b);
  a.close();
  resetDb();
});

test('schema is idempotent', () => {
  resetDb();
  const p = tmpDb();
  const db = getDb(p);
  const { initSchema } = require('../src/db/schema');
  assert.doesNotThrow(() => initSchema(db));
  db.close();
  resetDb();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/db.test.js`
Expected: FAIL — `Cannot find module '../src/db'`.

- [ ] **Step 3: Write `src/db/schema.js`**

```js
const SQL = `
CREATE TABLE IF NOT EXISTS broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL,
  status TEXT NOT NULL,
  content_type TEXT NOT NULL,
  content_text TEXT,
  media_cache_path TEXT,
  media_mimetype TEXT,
  media_filename TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  replied_message_id TEXT,
  created_at TEXT,
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS broadcast_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  broadcast_id INTEGER NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TEXT,
  error TEXT,
  FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id)
);
CREATE TABLE IF NOT EXISTS media_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mimetype TEXT,
  filename TEXT,
  created_at TEXT
);
`;

function initSchema(db) {
  db.exec(SQL);
}

module.exports = { initSchema };
```

- [ ] **Step 4: Write `src/db/index.js`**

```js
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { initSchema } = require('./schema');

let _db = null;
let _currentPath = null;

function getDb(dbPath) {
  if (_db && _currentPath === dbPath) return _db;
  if (_db) _db.close();
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  _db = new Database(dbPath);
  _db.pragma('journal_mode = WAL');
  initSchema(_db);
  _currentPath = dbPath;
  return _db;
}

function resetDb() {
  if (_db) { _db.close(); _db = null; _currentPath = null; }
}

module.exports = { getDb, resetDb };
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test test/db.test.js`
Expected: PASS — 3 tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/db/schema.js src/db/index.js test/db.test.js
git commit -m "feat: add sqlite connection and schema"
```

---

### Task 4: Registry (interface + ExcelRegistry + factory)

**Files:**
- Create: `src/registry/interface.js`, `src/registry/excel.js`, `src/registry/index.js`, `test/registry.test.js`

**Interfaces:**
- Consumes: config `groups_file`, `registry_backend`.
- Produces:
  - `class GroupRegistry` with methods `syncGroups(groups) -> {added, updated, inactive}`, `getGroupsByTag(tag) -> [{id, name, tag, memberCount}]`, `getAllTags() -> {tag: count}`.
  - `class ExcelRegistry extends GroupRegistry` (exceljs-backed).
  - `createRegistry(config) -> GroupRegistry` factory (throws for unknown backend).

- [ ] **Step 1: Write the failing test**

`test/registry.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ExcelRegistry } = require('../src/registry/excel');
const { createRegistry } = require('../src/registry');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-'));
  return path.join(dir, 'groups.xlsx');
}

test('syncGroups creates file with header and rows', async () => {
  const reg = new ExcelRegistry(tmpFile());
  const r = await reg.syncGroups([
    { id: 'g1@g.us', name: 'Grup Satu', memberCount: 10 },
    { id: 'g2@g.us', name: 'Grup Dua', memberCount: 20 }
  ]);
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.updated, 0);
  assert.strictEqual(r.inactive, 0);
});

test('syncGroups preserves tag column on update', async () => {
  const f = tmpFile();
  const reg = new ExcelRegistry(f);
  await reg.syncGroups([{ id: 'g1@g.us', name: 'Grup Satu', memberCount: 10 }]);
  // manually tag via a second registry write simulating user edit: re-open and write tag
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  ws.getRow(2).getCell(3).value = 'ai,webinar';
  await wb.xlsx.writeFile(f);

  const r = await reg.syncGroups([{ id: 'g1@g.us', name: 'Grup Satu Renamed', memberCount: 12 }]);
  assert.strictEqual(r.updated, 1);
  const groups = await reg.getGroupsByTag('ai');
  assert.strictEqual(groups.length, 1);
  assert.strictEqual(groups[0].name, 'Grup Satu Renamed');
});

test('syncGroups marks missing groups inactive', async () => {
  const reg = new ExcelRegistry(tmpFile());
  await reg.syncGroups([
    { id: 'g1@g.us', name: 'A', memberCount: 1 },
    { id: 'g2@g.us', name: 'B', memberCount: 1 }
  ]);
  const r = await reg.syncGroups([{ id: 'g1@g.us', name: 'A', memberCount: 1 }]);
  assert.strictEqual(r.inactive, 1);
  const groups = await reg.getGroupsByTag('ai');
  assert.strictEqual(groups.length, 0);
});

test('getGroupsByTag filters by tag and active status, case-insensitive, multi-tag', async () => {
  const reg = new ExcelRegistry(tmpFile());
  await reg.syncGroups([
    { id: 'g1@g.us', name: 'A', memberCount: 1 },
    { id: 'g2@g.us', name: 'B', memberCount: 1 },
    { id: 'g3@g.us', name: 'C', memberCount: 1 }
  ]);
  const ExcelJS = require('exceljs');
  const f = reg.filePath;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  ws.getRow(2).getCell(3).value = 'ai,webinar';
  ws.getRow(3).getCell(3).value = 'AI';
  ws.getRow(4).getCell(3).value = 'internal';
  await wb.xlsx.writeFile(f);

  const ai = await reg.getGroupsByTag('ai');
  assert.strictEqual(ai.length, 2);
  const internal = await reg.getGroupsByTag('internal');
  assert.strictEqual(internal.length, 1);
});

test('getAllTags returns unique tags with counts', async () => {
  const reg = new ExcelRegistry(tmpFile());
  await reg.syncGroups([
    { id: 'g1@g.us', name: 'A', memberCount: 1 },
    { id: 'g2@g.us', name: 'B', memberCount: 1 }
  ]);
  const ExcelJS = require('exceljs');
  const f = reg.filePath;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  ws.getRow(2).getCell(3).value = 'ai,webinar';
  ws.getRow(3).getCell(3).value = 'ai';
  await wb.xlsx.writeFile(f);

  const tags = await reg.getAllTags();
  assert.strictEqual(tags.ai, 2);
  assert.strictEqual(tags.webinar, 1);
});

test('createRegistry returns ExcelRegistry for excel backend', () => {
  const reg = createRegistry({ registry_backend: 'excel', groups_file: 'data/groups.xlsx' });
  assert.ok(reg instanceof ExcelRegistry);
});

test('createRegistry throws for unknown backend', () => {
  assert.throws(() => createRegistry({ registry_backend: 'csv' }), /Unknown registry_backend/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/registry.test.js`
Expected: FAIL — `Cannot find module '../src/registry/excel'`.

- [ ] **Step 3: Write `src/registry/interface.js`**

```js
class GroupRegistry {
  async syncGroups(groups) { throw new Error('syncGroups not implemented'); }
  async getGroupsByTag(tag) { throw new Error('getGroupsByTag not implemented'); }
  async getAllTags() { throw new Error('getAllTags not implemented'); }
}

module.exports = { GroupRegistry };
```

- [ ] **Step 4: Write `src/registry/excel.js`**

```js
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { GroupRegistry } = require('./interface');

const SHEET_NAME = 'Groups';
const HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];

function parseTags(raw) {
  return String(raw || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

class ExcelRegistry extends GroupRegistry {
  constructor(filePath) {
    super();
    this.filePath = filePath;
  }

  async _readOrCreateWorkbook() {
    const wb = new ExcelJS.Workbook();
    if (fs.existsSync(this.filePath)) {
      await wb.xlsx.readFile(this.filePath);
    }
    let ws = wb.getWorksheet(SHEET_NAME);
    if (!ws) {
      ws = wb.addWorksheet(SHEET_NAME);
      ws.addRow(HEADERS);
    }
    return { wb, ws };
  }

  async syncGroups(groups) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const { wb, ws } = await this._readOrCreateWorkbook();

    const colMap = {};
    ws.getRow(1).eachCell((cell, colNumber) => { colMap[cell.value] = colNumber; });

    const existing = {};
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const gid = row.getCell(colMap.group_id).value;
      if (gid) existing[gid] = row;
    }

    const waIds = new Set(groups.map(g => g.id));
    const now = new Date().toISOString();
    let added = 0, updated = 0, inactive = 0;

    for (const g of groups) {
      if (existing[g.id]) {
        const row = existing[g.id];
        const prevName = row.getCell(colMap.group_name).value;
        row.getCell(colMap.group_name).value = g.name;
        row.getCell(colMap.member_count).value = g.memberCount;
        row.getCell(colMap.last_synced).value = now;
        row.getCell(colMap.status).value = 'active';
        if (prevName !== g.name) updated++;
      } else {
        const newRow = ws.addRow([g.id, g.name, '', 'active', g.memberCount, now]);
        existing[g.id] = newRow;
        added++;
      }
    }

    for (const [gid, row] of Object.entries(existing)) {
      if (!waIds.has(gid)) {
        if (row.getCell(colMap.status).value === 'active') {
          row.getCell(colMap.status).value = 'inactive';
          inactive++;
        }
      }
    }

    await wb.xlsx.writeFile(this.filePath);
    return { added, updated, inactive };
  }

  async _readAll() {
    if (!fs.existsSync(this.filePath)) return [];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(this.filePath);
    const ws = wb.getWorksheet(SHEET_NAME);
    if (!ws) return [];
    const colMap = {};
    ws.getRow(1).eachCell((cell, colNumber) => { colMap[cell.value] = colNumber; });
    const rows = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const gid = row.getCell(colMap.group_id).value;
      if (!gid) continue;
      rows.push({
        group_id: gid,
        group_name: row.getCell(colMap.group_name).value,
        tag: row.getCell(colMap.tag).value || '',
        status: row.getCell(colMap.status).value,
        member_count: row.getCell(colMap.member_count).value
      });
    }
    return rows;
  }

  async getGroupsByTag(tag) {
    const want = String(tag).trim().toLowerCase();
    const rows = await this._readAll();
    return rows
      .filter(r => r.status === 'active')
      .filter(r => parseTags(r.tag).includes(want))
      .map(r => ({ id: r.group_id, name: r.group_name, tag: r.tag, memberCount: r.member_count }));
  }

  async getAllTags() {
    const rows = await this._readAll();
    const counts = {};
    for (const r of rows) {
      if (r.status !== 'active') continue;
      for (const t of parseTags(r.tag)) counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }
}

module.exports = { ExcelRegistry };
```

- [ ] **Step 5: Write `src/registry/index.js`**

```js
const { ExcelRegistry } = require('./excel');

function createRegistry(config) {
  switch (config.registry_backend) {
    case 'excel':
      return new ExcelRegistry(config.groups_file);
    case 'sheets':
      throw new Error('Sheets backend not yet implemented');
    default:
      throw new Error(`Unknown registry_backend: ${config.registry_backend}`);
  }
}

module.exports = { createRegistry };
```

- [ ] **Step 6: Run test to verify it passes**

Run: `node --test test/registry.test.js`
Expected: PASS — 7 tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/registry/interface.js src/registry/excel.js src/registry/index.js test/registry.test.js
git commit -m "feat: add excel group registry with pluggable interface"
```

---

### Task 5: Auth Module

**Files:**
- Create: `src/auth.js`, `test/auth.test.js`

**Interfaces:**
- Consumes: config `owner_number`.
- Produces: `isOwner(msg, ownerNumber)` → boolean. True if `msg.from === ownerNumber` OR `msg.author === ownerNumber` (covers DM-to-self and group-context messages).

- [ ] **Step 1: Write the failing test**

`test/auth.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { isOwner } = require('../src/auth');

test('isOwner true when msg.from matches (DM)', () => {
  assert.strictEqual(isOwner({ from: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner true when msg.author matches (group context)', () => {
  assert.strictEqual(isOwner({ from: 'grp@g.us', author: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner false for non-owner', () => {
  assert.strictEqual(isOwner({ from: '999@c.us' }, '6281@c.us'), false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/auth.test.js`
Expected: FAIL — `Cannot find module '../src/auth'`.

- [ ] **Step 3: Write `src/auth.js`**

```js
function isOwner(msg, ownerNumber) {
  return msg.from === ownerNumber || msg.author === ownerNumber;
}

module.exports = { isOwner };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/auth.test.js`
Expected: PASS — 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/auth.js test/auth.test.js
git commit -m "feat: add owner authorization check"
```

---

### Task 6: Command Parser

**Files:**
- Create: `src/commands/parser.js`, `test/parser.test.js`

**Interfaces:**
- Consumes: message text (string).
- Produces:
  - `parseCommand(text)` → `{ command, args }` or `null`. Recognizes: `!sync`, `!broadcast`, `!yes`, `!cancel`, `!resume`, `!abort`, `!grouptags`, `!help`.
  - `parseTagArg(args)` → lowercased tag string or `null` (null if args empty or doesn't start with `!`).

- [ ] **Step 1: Write the failing test**

`test/parser.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { parseCommand, parseTagArg } = require('../src/commands/parser');

test('parseCommand returns null for non-command', () => {
  assert.strictEqual(parseCommand('halo'), null);
  assert.strictEqual(parseCommand(''), null);
  assert.strictEqual(parseCommand(null), null);
});

test('parseCommand recognizes bare command', () => {
  assert.deepStrictEqual(parseCommand('!sync'), { command: '!sync', args: '' });
  assert.deepStrictEqual(parseCommand('!help'), { command: '!help', args: '' });
});

test('parseCommand recognizes command with args', () => {
  assert.deepStrictEqual(parseCommand('!broadcast !ai'), { command: '!broadcast', args: '!ai' });
});

test('parseCommand trims whitespace', () => {
  assert.deepStrictEqual(parseCommand('  !yes  '), { command: '!yes', args: '' });
});

test('parseCommand does not match prefix-only (!bro)', () => {
  assert.strictEqual(parseCommand('!broad'), null);
});

test('parseTagArg returns lowercased tag', () => {
  assert.strictEqual(parseTagArg('!AI'), 'ai');
  assert.strictEqual(parseTagArg('!ai'), 'ai');
});

test('parseTagArg returns null when no leading bang', () => {
  assert.strictEqual(parseTagArg('ai'), null);
  assert.strictEqual(parseTagArg(''), null);
  assert.strictEqual(parseTagArg(null), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/parser.test.js`
Expected: FAIL — `Cannot find module '../src/commands/parser'`.

- [ ] **Step 3: Write `src/commands/parser.js`**

```js
const COMMANDS = ['!broadcast', '!cancel', '!abort', '!resume', '!sync', '!yes', '!grouptags', '!help'];

function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  for (const cmd of COMMANDS) {
    if (trimmed === cmd) return { command: cmd, args: '' };
    if (trimmed.startsWith(cmd + ' ')) return { command: cmd, args: trimmed.slice(cmd.length).trim() };
  }
  return null;
}

function parseTagArg(args) {
  if (!args || !args.startsWith('!')) return null;
  return args.slice(1).trim().toLowerCase();
}

module.exports = { parseCommand, parseTagArg };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/parser.test.js`
Expected: PASS — 7 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/commands/parser.js test/parser.test.js
git commit -m "feat: add command parser and tag argument parser"
```

---

### Task 7: PlanStore (in-memory broadcast plans)

**Files:**
- Create: `src/commands/plans.js`, `test/plans.test.js`

**Interfaces:**
- Consumes: n/a (in-memory).
- Produces: `class PlanStore` with methods:
  - `create({ owner, contentMessage, groups, tag })` → plan object `{ id, owner, contentMessage, groups, tag, status: 'pending', planMessageId: null, createdAt }`.
  - `get(id)` → plan or undefined.
  - `getByPlanMessageId(msgId)` → plan or null.
  - `setPlanMessageId(id, msgId)` → void.
  - `confirm(id)` / `cancel(id)` → plan (sets status).
  - `remove(id)` → void.

- [ ] **Step 1: Write the failing test**

`test/plans.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { PlanStore } = require('../src/commands/plans');

test('create returns pending plan with unique id', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  assert.strictEqual(p.status, 'pending');
  assert.strictEqual(p.tag, 'ai');
  assert.ok(p.id);
});

test('getByPlanMessageId finds plan after setPlanMessageId', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.setPlanMessageId(p.id, 'msg123');
  assert.strictEqual(s.getByPlanMessageId('msg123'), p);
  assert.strictEqual(s.getByPlanMessageId('nope'), null);
});

test('confirm sets status to confirmed', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.confirm(p.id);
  assert.strictEqual(p.status, 'confirmed');
});

test('cancel sets status to cancelled', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.cancel(p.id);
  assert.strictEqual(p.status, 'cancelled');
});

test('remove deletes plan', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.remove(p.id);
  assert.strictEqual(s.get(p.id), undefined);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/plans.test.js`
Expected: FAIL — `Cannot find module '../src/commands/plans'`.

- [ ] **Step 3: Write `src/commands/plans.js`**

```js
class PlanStore {
  constructor() {
    this._plans = new Map();
    this._seq = 0;
  }

  create({ owner, contentMessage, groups, tag }) {
    const id = `plan_${++this._seq}_${Date.now()}`;
    const plan = {
      id, owner, contentMessage, groups, tag,
      status: 'pending', planMessageId: null, createdAt: Date.now()
    };
    this._plans.set(id, plan);
    return plan;
  }

  get(id) { return this._plans.get(id); }

  getByPlanMessageId(msgId) {
    for (const p of this._plans.values()) {
      if (p.planMessageId === msgId) return p;
    }
    return null;
  }

  setPlanMessageId(id, msgId) {
    const p = this._plans.get(id);
    if (p) p.planMessageId = msgId;
  }

  confirm(id) {
    const p = this._plans.get(id);
    if (p) p.status = 'confirmed';
    return p;
  }

  cancel(id) {
    const p = this._plans.get(id);
    if (p) p.status = 'cancelled';
    return p;
  }

  remove(id) { this._plans.delete(id); }
}

module.exports = { PlanStore };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/plans.test.js`
Expected: PASS — 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/commands/plans.js test/plans.test.js
git commit -m "feat: add in-memory plan store for broadcast confirmations"
```

---

### Task 8: Media Module

**Files:**
- Create: `src/media.js`, `test/media.test.js`

**Interfaces:**
- Consumes: whatsapp-web.js `Message` object (for `downloadMedia`), config `media_dir`.
- Produces:
  - `mediaType(message)` → `'text' | 'image' | 'document'` (pure, based on `message.type`).
  - `downloadMedia(message, mediaDir, key)` → `{ filePath, mimetype, filename }` or `null`. Writes base64 `media.data` to `mediaDir/<key>_<safefilename>`. Creates `mediaDir` if missing. Returns null if `message.downloadMedia()` returns falsy.

- [ ] **Step 1: Write the failing test**

`test/media.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { mediaType, downloadMedia } = require('../src/media');

test('mediaType returns text for chat/text', () => {
  assert.strictEqual(mediaType({ type: 'chat' }), 'text');
  assert.strictEqual(mediaType({ type: 'text' }), 'text');
});

test('mediaType returns image for image/video/sticker', () => {
  assert.strictEqual(mediaType({ type: 'image' }), 'image');
  assert.strictEqual(mediaType({ type: 'video' }), 'image');
  assert.strictEqual(mediaType({ type: 'sticker' }), 'image');
});

test('mediaType returns document for document/audio/ptt', () => {
  assert.strictEqual(mediaType({ type: 'document' }), 'document');
  assert.strictEqual(mediaType({ type: 'audio' }), 'document');
  assert.strictEqual(mediaType({ type: 'ptt' }), 'document');
});

test('downloadMedia writes file and returns info', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeMsg = {
    async downloadMedia() {
      return { data: Buffer.from('hello').toString('base64'), mimetype: 'image/png', filename: 'pic.png' };
    }
  };
  const info = await downloadMedia(fakeMsg, dir, 'b1');
  assert.ok(info);
  assert.strictEqual(info.mimetype, 'image/png');
  assert.ok(fs.existsSync(info.filePath));
  assert.strictEqual(fs.readFileSync(info.filePath, 'utf8'), 'hello');
});

test('downloadMedia returns null when no media', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeMsg = { async downloadMedia() { return null; } };
  const info = await downloadMedia(fakeMsg, dir, 'b1');
  assert.strictEqual(info, null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/media.test.js`
Expected: FAIL — `Cannot find module '../src/media'`.

- [ ] **Step 3: Write `src/media.js`**

```js
const fs = require('fs');
const path = require('path');

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf'
};

function mimeToExt(mime) {
  return EXT_BY_MIME[mime] || '';
}

function mediaType(message) {
  const t = message && message.type;
  if (t === 'chat' || t === 'text') return 'text';
  if (t === 'image' || t === 'video' || t === 'sticker') return 'image';
  if (t === 'document' || t === 'audio' || t === 'ptt') return 'document';
  return 'text';
}

function safeName(name) {
  return String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function downloadMedia(message, mediaDir, key) {
  const media = await message.downloadMedia();
  if (!media) return null;
  fs.mkdirSync(mediaDir, { recursive: true });
  const original = media.filename || `media${mimeToExt(media.mimetype)}`;
  const filename = `${key}_${safeName(original)}`;
  const filePath = path.join(mediaDir, filename);
  fs.writeFileSync(filePath, Buffer.from(media.data, 'base64'));
  return { filePath, mimetype: media.mimetype, filename: original };
}

module.exports = { mediaType, downloadMedia, mimeToExt };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/media.test.js`
Expected: PASS — 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/media.js test/media.test.js
git commit -m "feat: add media type detection and download helper"
```

---

### Task 9: Broadcast Engine (pure orchestration)

**Files:**
- Create: `src/broadcast/engine.js`, `test/engine.test.js`

**Interfaces:**
- Consumes: `db` (better-sqlite3), injected `sendFn(broadcast, item)` callback, `onProgress(info)` callback.
- Produces:
  - `runBroadcast({ db, broadcastId, delayMin, delayMax, sendFn, onProgress })` → Promise. Reads broadcast row, iterates `pending` items, calls `sendFn`, updates DB per item, calls `onProgress` with `{ ok, group, sent, failed, total, error? }`. Random delay between items (skip delay on first). Sets broadcast `completed` at end.
  - `randomDelay(min, max)` → integer seconds.
  - `sleep(ms)` → Promise.
  - No `whatsapp-web.js` import (keeps module unit-testable).

- [ ] **Step 1: Write the failing test**

`test/engine.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { runBroadcast, randomDelay, sleep } = require('../src/broadcast/engine');
const { getDb, resetDb } = require('../src/db');

function setupDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'eng-')), 't.db');
  const db = getDb(p);
  const ins = db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES (?, 'in_progress', 'text', ?, ?, 0, 0, ?)`);
  const res = ins.run('ai', 'hello', 3, new Date().toISOString());
  const bid = res.lastInsertRowid;
  const itemStmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, "pending")');
  itemStmt.run(bid, 'g1@g.us', 'Grup 1');
  itemStmt.run(bid, 'g2@g.us', 'Grup 2');
  itemStmt.run(bid, 'g3@g.us', 'Grup 3');
  return { db, bid, dbPath: p };
}

test('randomDelay within range', () => {
  for (let i = 0; i < 20; i++) {
    const d = randomDelay(1, 5);
    assert.ok(d >= 1 && d <= 5);
  }
});

test('sleep resolves', async () => {
  await sleep(10);
  assert.ok(true);
});

test('runBroadcast sends all items and marks completed', async () => {
  const { db, bid, dbPath } = setupDb();
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onProgress: async () => {}
  });
  assert.deepStrictEqual(calls, ['g1@g.us', 'g2@g.us', 'g3@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 3);
  assert.strictEqual(b.failed, 0);
  db.close();
  resetDb();
});

test('runBroadcast marks failed and continues', async () => {
  const { db, bid } = setupDb();
  let n = 0;
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { n++; if (n === 2) throw new Error('boom'); },
    onProgress: async () => {}
  });
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.sent, 2);
  assert.strictEqual(b.failed, 1);
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id=? ORDER BY id').all(bid);
  assert.strictEqual(items[1].status, 'failed');
  assert.strictEqual(items[1].error, 'boom');
  db.close();
  resetDb();
});

test('runBroadcast onProgress receives ok and error info', async () => {
  const { db, bid } = setupDb();
  const events = [];
  let n = 0;
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { n++; if (n === 3) throw new Error('x'); },
    onProgress: async (info) => events.push(info)
  });
  assert.strictEqual(events[0].ok, true);
  assert.strictEqual(events[1].ok, true);
  assert.strictEqual(events[2].ok, false);
  assert.strictEqual(events[2].error, 'x');
  db.close();
  resetDb();
});

test('runBroadcast resumes from existing sent count (skips done items)', async () => {
  const { db, bid } = setupDb();
  db.prepare('UPDATE broadcast_items SET status="sent" WHERE group_id=?').run('g1@g.us');
  db.prepare('UPDATE broadcasts SET sent=1 WHERE id=?').run(bid);
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onProgress: async () => {}
  });
  assert.deepStrictEqual(calls, ['g2@g.us', 'g3@g.us']);
  db.close();
  resetDb();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/engine.test.js`
Expected: FAIL — `Cannot find module '../src/broadcast/engine'`.

- [ ] **Step 3: Write `src/broadcast/engine.js`**

```js
function randomDelay(minSec, maxSec) {
  const lo = Math.min(minSec, maxSec);
  const hi = Math.max(minSec, maxSec);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runBroadcast({ db, broadcastId, delayMin, delayMax, sendFn, onProgress }) {
  const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
  if (!b) throw new Error(`broadcast ${broadcastId} not found`);
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id = ? AND status = ?').all(broadcastId, 'pending');
  let sent = b.sent;
  let failed = b.failed;
  let isFirst = sent === 0 && failed === 0;

  for (const item of items) {
    if (!isFirst) await sleep(randomDelay(delayMin, delayMax) * 1000);
    isFirst = false;
    try {
      await sendFn(b, item);
      sent++;
      db.prepare('UPDATE broadcast_items SET status = ?, sent_at = ? WHERE id = ?')
        .run('sent', new Date().toISOString(), item.id);
      db.prepare('UPDATE broadcasts SET sent = ? WHERE id = ?').run(sent, broadcastId);
      if (onProgress) await onProgress({ ok: true, group: item.group_name, sent, failed, total: b.total });
    } catch (err) {
      failed++;
      const msg = String((err && err.message) || err);
      db.prepare('UPDATE broadcast_items SET status = ?, error = ? WHERE id = ?')
        .run('failed', msg, item.id);
      db.prepare('UPDATE broadcasts SET failed = ? WHERE id = ?').run(failed, broadcastId);
      if (onProgress) await onProgress({ ok: false, group: item.group_name, error: msg, sent, failed, total: b.total });
    }
  }

  db.prepare('UPDATE broadcasts SET status = ?, completed_at = ? WHERE id = ?')
    .run('completed', new Date().toISOString(), broadcastId);
}

module.exports = { runBroadcast, randomDelay, sleep };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/engine.test.js`
Expected: PASS — 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/broadcast/engine.js test/engine.test.js
git commit -m "feat: add broadcast engine with resumable send loop"
```

---

### Task 10: Broadcast Sender (WA wrapper)

**Files:**
- Create: `src/broadcast/sender.js`

**Interfaces:**
- Consumes: `client` (whatsapp-web.js Client), `broadcast` row, `item` row.
- Produces: `sendOne(client, broadcast, item)` → Promise. Sends text via `client.sendMessage(groupId, text)` for `content_type='text'`; otherwise builds `MessageMedia.fromFilePath(media_cache_path)` and sends with caption.
- No unit test (thin WA wrapper; verified via manual integration in Task 17).

- [ ] **Step 1: Write `src/broadcast/sender.js`**

```js
const { MessageMedia } = require('whatsapp-web.js');

async function sendOne(client, broadcast, item) {
  if (broadcast.content_type === 'text') {
    await client.sendMessage(item.group_id, broadcast.content_text);
  } else {
    const media = MessageMedia.fromFilePath(broadcast.media_cache_path);
    await client.sendMessage(item.group_id, media, {
      caption: broadcast.content_text || undefined
    });
  }
}

module.exports = { sendOne };
```

- [ ] **Step 2: Verify it loads without syntax errors**

Run: `node -e "require('./src/broadcast/sender.js'); console.log('ok')"`
Expected: prints `ok` (whatsapp-web.js loads; no WA connection started).

- [ ] **Step 3: Commit**

```bash
git add src/broadcast/sender.js
git commit -m "feat: add whatsapp send wrapper for text and media"
```

---

### Task 11: Resume Module

**Files:**
- Create: `src/broadcast/resume.js`, `test/resume.test.js`

**Interfaces:**
- Consumes: `db`, `client`, `ownerNumber`.
- Produces:
  - `findInterruptedBroadcasts(db)` → array of broadcast rows with `status='in_progress'`.
  - `notifyInterrupted({ client, db, owner })` → Promise. Sends a WhatsApp message to `owner` for each interrupted broadcast describing tag + sent/total.

- [ ] **Step 1: Write the failing test**

`test/resume.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { findInterruptedBroadcasts, notifyInterrupted } = require('../src/broadcast/resume');
const { getDb, resetDb } = require('../src/db');

function setupDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'res-')), 't.db');
  const db = getDb(p);
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES (?, 'in_progress', 'text', ?, ?, ?, 0, ?)`).run('ai', 'hi', 5, 2, new Date().toISOString());
  return { db, dbPath: p };
}

test('findInterruptedBroadcasts returns in_progress rows', () => {
  const { db } = setupDb();
  const list = findInterruptedBroadcasts(db);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].tag, 'ai');
  db.close();
  resetDb();
});

test('notifyInterrupted sends a message per interrupted broadcast', async () => {
  const { db } = setupDb();
  const sent = [];
  const fakeClient = { async sendMessage(to, text) { sent.push({ to, text }); } };
  await notifyInterrupted({ client: fakeClient, db, owner: 'me@c.us' });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'me@c.us');
  assert.match(sent[0].text, /ai/);
  assert.match(sent[0].text, /2\/5/);
  db.close();
  resetDb();
});

test('notifyInterrupted sends nothing when no interrupted broadcasts', async () => {
  const { db } = setupDb();
  db.prepare("UPDATE broadcasts SET status='completed' WHERE 1=1").run();
  const sent = [];
  const fakeClient = { async sendMessage() { sent.push(true); } };
  await notifyInterrupted({ client: fakeClient, db, owner: 'me@c.us' });
  assert.strictEqual(sent.length, 0);
  db.close();
  resetDb();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/resume.test.js`
Expected: FAIL — `Cannot find module '../src/broadcast/resume'`.

- [ ] **Step 3: Write `src/broadcast/resume.js`**

```js
function findInterruptedBroadcasts(db) {
  return db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
}

async function notifyInterrupted({ client, db, owner }) {
  const list = findInterruptedBroadcasts(db);
  for (const b of list) {
    const text = `Ditemukan broadcast tertunda tag "${b.tag}" (${b.sent}/${b.total} terkirim). Reply !resume untuk lanjut, !abort untuk batal.`;
    await client.sendMessage(owner, text);
  }
}

module.exports = { findInterruptedBroadcasts, notifyInterrupted };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/resume.test.js`
Expected: PASS — 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/broadcast/resume.js test/resume.test.js
git commit -m "feat: add interrupted broadcast detection and startup notification"
```

---

### Task 12: Sync Handler (`!sync`)

**Files:**
- Create: `src/commands/sync.js`, `test/sync.test.js`

**Interfaces:**
- Consumes: `{ client, registry, msg }`.
- Produces: `handleSync({ client, registry, msg })` → Promise. Calls `client.getChats()`, filters `chat.isGroup`, maps to `{ id: chat.id._serialized, name: chat.name, memberCount: chat.participantCount }`, calls `registry.syncGroups` with retry (3x, 2s between), replies summary or error to `msg`.

- [ ] **Step 1: Write the failing test**

`test/sync.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { handleSync } = require('../src/commands/sync');

function fakeClient(groups) {
  return {
    async getChats() {
      return groups.map(g => ({
        isGroup: g.isGroup !== false,
        id: { _serialized: g.id },
        name: g.name,
        participantCount: g.count
      }));
    }
  };
}

function fakeMsg() {
  const replies = [];
  return { replies, async reply(text) { replies.push(text); return { id: { _serialized: 'r' + replies.length } }; } };
}

test('handleSync replies with summary on success', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5 }, { id: 'g2@g.us', name: 'B', count: 7 }]);
  let synced;
  const registry = { async syncGroups(g) { synced = g; return { added: 2, updated: 0, inactive: 0 }; } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.strictEqual(synced.length, 2);
  assert.strictEqual(synced[0].id, 'g1@g.us');
  assert.ok(msg.replies[0].includes('2 grup baru'));
});

test('handleSync filters out non-group chats', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5, isGroup: false }]);
  const registry = { async syncGroups(g) { return { added: g.length, updated: 0, inactive: 0 }; } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.ok(msg.replies[0].includes('0 grup baru'));
});

test('handleSync replies error after 3 failed write attempts', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5 }]);
  const registry = { async syncGroups() { throw new Error('locked'); } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.ok(msg.replies[0].toLowerCase().includes('gagal'));
  assert.ok(msg.replies[0].toLowerCase().includes('locked'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/sync.test.js`
Expected: FAIL — `Cannot find module '../src/commands/sync'`. (Note: the retry test will take ~4s due to 2s×2 sleeps; that's acceptable.)

- [ ] **Step 3: Write `src/commands/sync.js`**

```js
const { sleep } = require('../broadcast/engine');

async function handleSync({ client, registry, msg }) {
  const chats = await client.getChats();
  const groups = chats
    .filter(c => c.isGroup)
    .map(c => ({ id: c.id._serialized, name: c.name, memberCount: c.participantCount }));

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await registry.syncGroups(groups);
      await msg.reply(`Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groups.length} grup.`);
      return;
    } catch (err) {
      if (attempt === 3) {
        await msg.reply(`Gagal sync ke Excel: ${err.message}. Pastikan file groups.xlsx tidak terbuka di Excel.`);
        return;
      }
      await sleep(2000);
    }
  }
}

module.exports = { handleSync };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/sync.test.js`
Expected: PASS — 3 tests pass (the error-retry test takes ~4s).

- [ ] **Step 5: Commit**

```bash
git add src/commands/sync.js test/sync.test.js
git commit -m "feat: add !sync command handler with retry on excel lock"
```

---

### Task 13: Broadcast Handler (`!broadcast !<tag>`)

**Files:**
- Create: `src/commands/broadcast.js`, `test/broadcast.test.js`

**Interfaces:**
- Consumes: `{ client, registry, msg, planStore }`.
- Produces: `handleBroadcast({ client, registry, msg, planStore })` → Promise. Validates reply context, parses tag, fetches groups, creates plan, replies with numbered plan and asks for `!yes`/`!cancel`. Records `planMessageId` on the plan from the sent reply's id.

- [ ] **Step 1: Write the failing test**

`test/broadcast.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { handleBroadcast } = require('../src/commands/broadcast');
const { PlanStore } = require('../src/commands/plans');

function fakeMsg(body, opts = {}) {
  const replies = [];
  const m = {
    body,
    from: 'me@c.us',
    hasQuotedMsg: !!opts.quoted,
    replies,
    async reply(text) { const r = { id: { _serialized: 'reply_' + (replies.length + 1) } }; replies.push({ text, id: r.id._serialized }); return r; },
    async getQuotedMessage() { return opts.quoted || null; }
  };
  return m;
}

test('handleBroadcast requires reply context', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: null });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Reply pesan konten'));
});

test('handleBroadcast reports when no groups match tag', async () => {
  const registry = { async getGroupsByTag() { return []; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Tidak ada grup aktif'));
});

test('handleBroadcast creates plan and replies numbered list', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g1', name: 'Grup 1', memberCount: 5 }, { id: 'g2', name: 'Grup 2', memberCount: 7 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.strictEqual(planStore._plans.size, 1);
  const plan = [...planStore._plans.values()][0];
  assert.strictEqual(plan.tag, 'ai');
  assert.strictEqual(plan.groups.length, 2);
  assert.ok(msg.replies[0].text.includes('1. Grup 1'));
  assert.ok(msg.replies[0].text.includes('2. Grup 2'));
  assert.ok(msg.replies[0].text.includes('!yes'));
  assert.strictEqual(plan.planMessageId, 'reply_1');
});

test('handleBroadcast rejects bad tag format', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Format'));
  assert.strictEqual(planStore._plans.size, 0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/broadcast.test.js`
Expected: FAIL — `Cannot find module '../src/commands/broadcast'`.

- [ ] **Step 3: Write `src/commands/broadcast.js`**

```js
const { parseTagArg } = require('./parser');

async function handleBroadcast({ client, registry, msg, planStore }) {
  const args = msg.body.replace('!broadcast', '').trim();
  const tag = parseTagArg(args);
  if (!tag) {
    await msg.reply('Format: !broadcast !<tag> (reply pesan konten)');
    return;
  }
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan konten dengan perintah ini.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const groups = await registry.getGroupsByTag(tag);
  if (!groups.length) {
    await msg.reply(`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di Excel.`);
    return;
  }
  const plan = planStore.create({ owner: msg.from, contentMessage: quoted, groups, tag });
  const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
  const sent = await msg.reply(`Rencana broadcast tag "${tag}" — ${groups.length} grup:\n${list}\n\nReply !yes untuk kirim, !cancel untuk batal.`);
  planStore.setPlanMessageId(plan.id, sent.id._serialized);
}

module.exports = { handleBroadcast };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/broadcast.test.js`
Expected: PASS — 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/commands/broadcast.js test/broadcast.test.js
git commit -m "feat: add !broadcast command that builds a confirmation plan"
```

---

### Task 14: Confirm Handlers (`!yes` / `!cancel` / `!resume` / `!abort`)

**Files:**
- Create: `src/commands/confirm.js`, `test/confirm.test.js`

**Interfaces:**
- Consumes: `{ client, registry, msg, planStore, db, config }` for `!yes`/`!cancel`; `{ client, msg, db, config }` for `!resume`/`!abort`.
- Produces:
  - `handleYes(...)`: matches plan by replied message id → confirms → determines content_type via `mediaType` → downloads media (if non-text) → inserts `broadcasts` + `broadcast_items` rows → removes plan → runs `runBroadcast` with `sendFn` wired to `sender.sendOne` and `onProgress` replying per item, then final summary.
  - `handleCancel(...)`: matches plan by replied id → cancels → removes → replies "Dibatalkan."
  - `handleResume(...)`: finds most recent `in_progress` broadcast → replies "Melanjutkan..." → runs `runBroadcast` on pending items → final summary.
  - `handleAbort(...)`: finds most recent `in_progress` broadcast → marks pending items `skipped` → broadcast `aborted` → replies summary.

- [ ] **Step 1: Write the failing test**

`test/confirm.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { handleYes, handleCancel, handleResume, handleAbort } = require('../src/commands/confirm');
const { PlanStore } = require('../src/commands/plans');
const { getDb, resetDb } = require('../src/db');

function fakeMsg(body, opts = {}) {
  const replies = [];
  return {
    body,
    from: 'me@c.us',
    hasQuotedMsg: !!opts.quotedId,
    async getQuotedMessage() { return { id: { _serialized: opts.quotedId } }; },
    async reply(text) { replies.push(text); return { id: { _serialized: 'r' + replies.length } }; },
    replies
  };
}

function setupPlan(planStore, opts = {}) {
  const plan = planStore.create({
    owner: 'me@c.us',
    contentMessage: { id: { _serialized: 'content1' }, type: 'chat', body: 'hello', async downloadMedia() { return null; } },
    groups: [{ id: 'g1@g.us', name: 'Grup 1', memberCount: 1 }, { id: 'g2@g.us', name: 'Grup 2', memberCount: 1 }],
    tag: 'ai'
  });
  plan.planMessageId = opts.planMsgId || 'plan_msg_1';
  return plan;
}

function newDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-')), 't.db');
  return { db: getDb(p), dbPath: p };
}

test('handleYes without reply tells user to reply to plan', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const msg = fakeMsg('!yes', { quotedId: null });
  await handleYes({ msg, planStore, db, config: { media_dir: 'data/media', delay_min_sec: 0, delay_max_sec: 0 } });
  assert.ok(msg.replies[0].includes('Reply pesan rencana'));
});

test('handleYes with no matching plan says none waiting', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const msg = fakeMsg('!yes', { quotedId: 'unknown_plan' });
  await handleYes({ msg, planStore, db, config: { media_dir: 'data/media', delay_min_sec: 0, delay_max_sec: 0 } });
  assert.ok(msg.replies[0].includes('Tidak ada broadcast menunggu'));
});

test('handleYes confirms and runs broadcast, sends progress + summary', async () => {
  const planStore = new PlanStore();
  const { db, dbPath } = newDb();
  setupPlan(planStore, { planMsgId: 'plan_msg_1' });
  const sendCalls = [];
  const fakeClient = { async sendMessage(to, content) { sendCalls.push({ to, content }); } };
  const msg = fakeMsg('!yes', { quotedId: 'plan_msg_1' });
  await handleYes({
    client: fakeClient, msg, planStore, db,
    config: { media_dir: path.join(os.tmpdir(), 'med'), delay_min_sec: 0, delay_max_sec: 0 },
    sendFn: async (b, item) => { sendCalls.push(item.group_id); }
  });
  assert.strictEqual(planStore._plans.size, 0);
  assert.strictEqual(sendCalls.length, 2);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 2);
  const summary = msg.replies[msg.replies.length - 1];
  assert.ok(summary.includes('Selesai'));
  db.close();
  resetDb();
});

test('handleYes aborts when media download fails', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const plan = planStore.create({
    owner: 'me@c.us',
    contentMessage: { id: { _serialized: 'c1' }, type: 'image', caption: 'cap', async downloadMedia() { throw new Error('dl fail'); } },
    groups: [{ id: 'g1@g.us', name: 'G1', memberCount: 1 }],
    tag: 'ai'
  });
  plan.planMessageId = 'pm1';
  const msg = fakeMsg('!yes', { quotedId: 'pm1' });
  await handleYes({
    msg, planStore, db,
    config: { media_dir: path.join(os.tmpdir(), 'med'), delay_min_sec: 0, delay_max_sec: 0 }
  });
  assert.ok(msg.replies.some(r => r.includes('Gagal mengunduh media')));
  assert.ok(msg.replies.some(r => r.includes('dibatalkan')));
  const rows = db.prepare('SELECT * FROM broadcasts').all();
  assert.strictEqual(rows.length, 0);
  db.close();
  resetDb();
});

test('handleCancel cancels a pending plan', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  setupPlan(planStore, { planMsgId: 'pm1' });
  const msg = fakeMsg('!cancel', { quotedId: 'pm1' });
  await handleCancel({ msg, planStore });
  assert.strictEqual(planStore._plans.size, 0);
  assert.ok(msg.replies[0].includes('Dibatalkan'));
});

test('handleResume continues an interrupted broadcast', async () => {
  const { db, dbPath } = newDb();
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 2, 1, 0, ?)`).run(new Date().toISOString());
  db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, "sent")').run('g1@g.us', 'G1');
  db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, "pending")').run('g2@g.us', 'G2');
  const calls = [];
  const msg = fakeMsg('!resume', { quotedId: null });
  await handleResume({
    msg, db,
    config: { delay_min_sec: 0, delay_max_sec: 0 },
    sendFn: async (b, item) => { calls.push(item.group_id); }
  });
  assert.deepStrictEqual(calls, ['g2@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'completed');
  db.close();
  resetDb();
});

test('handleAbort aborts an interrupted broadcast', async () => {
  const { db } = newDb();
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 2, 1, 0, ?)`).run(new Date().toISOString());
  db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, "sent")').run('g1@g.us', 'G1');
  db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, "pending")').run('g2@g.us', 'G2');
  const msg = fakeMsg('!abort', { quotedId: null });
  await handleAbort({ msg, db });
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'aborted');
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id=?').all(1);
  assert.strictEqual(items[1].status, 'skipped');
  db.close();
  resetDb();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/confirm.test.js`
Expected: FAIL — `Cannot find module '../src/commands/confirm'`.

- [ ] **Step 3: Write `src/commands/confirm.js`**

```js
const { downloadMedia, mediaType } = require('../media');
const { runBroadcast } = require('../broadcast/engine');
const { sendOne } = require('../broadcast/sender');

async function handleYes({ client, msg, planStore, db, config, sendFn }) {
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan rencana broadcast dengan !yes.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const plan = planStore.getByPlanMessageId(quoted.id._serialized);
  if (!plan) {
    await msg.reply('Tidak ada broadcast menunggu konfirmasi.');
    return;
  }
  if (plan.status !== 'pending') {
    await msg.reply('Rencana ini sudah tidak aktif.');
    return;
  }
  planStore.confirm(plan.id);

  const contentMsg = plan.contentMessage;
  const type = mediaType(contentMsg);
  const text = type === 'text' ? contentMsg.body : (contentMsg.caption || contentMsg.body || '');

  let mediaInfo = null;
  if (type !== 'text') {
    try {
      mediaInfo = await downloadMedia(contentMsg, config.media_dir, Date.now());
    } catch (err) {
      await msg.reply(`Gagal mengunduh media: ${err.message}. Broadcast dibatalkan.`);
      planStore.cancel(plan.id);
      planStore.remove(plan.id);
      return;
    }
  }

  const now = new Date().toISOString();
  const res = db.prepare(
    `INSERT INTO broadcasts (tag, status, content_type, content_text, media_cache_path, media_mimetype, media_filename, total, sent, failed, replied_message_id, created_at)
     VALUES (?, 'in_progress', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  ).run(
    plan.tag, type,
    type === 'text' ? text : null,
    mediaInfo ? mediaInfo.filePath : null,
    mediaInfo ? mediaInfo.mimetype : null,
    mediaInfo ? mediaInfo.filename : null,
    plan.groups.length,
    contentMsg.id._serialized,
    now
  );
  const broadcastId = res.lastInsertRowid;

  const itemStmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, "pending")');
  const insertItems = db.transaction((groups) => {
    for (const g of groups) itemStmt.run(broadcastId, g.id, g.name);
  });
  insertItems(plan.groups);

  planStore.remove(plan.id);

  const sender = sendFn || ((b, item) => sendOne(client, b, item));
  runBroadcast({
    db, broadcastId,
    delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
    sendFn: sender,
    onProgress: async (info) => {
      const mark = info.ok ? '✓' : '✗';
      const line = info.ok
        ? `[${info.sent}/${info.total}] ${mark} ${info.group}`
        : `[${info.sent + info.failed}/${info.total}] ${mark} ${info.group} — ${info.error}`;
      await msg.reply(line);
    }
  }).then(async () => {
    const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
    await msg.reply(`Selesai: ${b.sent} terkirim, ${b.failed} gagal.`);
  }).catch(async (err) => {
    await msg.reply(`Broadcast error: ${err.message}`);
  });
}

async function handleCancel({ msg, planStore }) {
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan rencana dengan !cancel.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const plan = planStore.getByPlanMessageId(quoted.id._serialized);
  if (plan) {
    planStore.cancel(plan.id);
    planStore.remove(plan.id);
    await msg.reply('Dibatalkan.');
  } else {
    await msg.reply('Tidak ada rencana yang bisa dibatalkan.');
  }
}

async function handleResume({ client, msg, db, config, sendFn }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await msg.reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  await msg.reply(`Melanjutkan broadcast tag "${b.tag}" (${b.sent}/${b.total})...`);
  const sender = sendFn || ((bb, item) => sendOne(client, bb, item));
  runBroadcast({
    db, broadcastId: b.id,
    delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
    sendFn: sender,
    onProgress: async (info) => {
      const mark = info.ok ? '✓' : '✗';
      const line = info.ok
        ? `[${info.sent}/${info.total}] ${mark} ${info.group}`
        : `[${info.sent + info.failed}/${info.total}] ${mark} ${info.group} — ${info.error}`;
      await msg.reply(line);
    }
  }).then(async () => {
    const bb = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(b.id);
    await msg.reply(`Selesai: ${bb.sent} terkirim, ${bb.failed} gagal.`);
  });
}

async function handleAbort({ msg, db }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await msg.reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  db.prepare('UPDATE broadcast_items SET status = "skipped" WHERE broadcast_id = ? AND status = "pending"').run(b.id);
  db.prepare('UPDATE broadcasts SET status = "aborted", completed_at = ? WHERE id = ?').run(new Date().toISOString(), b.id);
  await msg.reply(`Broadcast tag "${b.tag}" dibatalkan. ${b.sent} sudah terkirim.`);
}

module.exports = { handleYes, handleCancel, handleResume, handleAbort };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/confirm.test.js`
Expected: PASS — 7 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/commands/confirm.js test/confirm.test.js
git commit -m "feat: add !yes/!cancel/!resume/!abort handlers"
```

---

### Task 15: Help Handler (`!help` / `!grouptags`)

**Files:**
- Create: `src/commands/help.js`, `test/help.test.js`

**Interfaces:**
- Consumes: `{ registry, msg }` for `!grouptags`; `{ msg }` for `!help`.
- Produces:
  - `handleHelp({ msg })` → replies a static command list (Indonesian, with examples).
  - `handleGroupTags({ registry, msg })` → replies the unique tags with counts.

- [ ] **Step 1: Write the failing test**

`test/help.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { handleHelp, handleGroupTags } = require('../src/commands/help');

function fakeMsg() {
  const replies = [];
  return { replies, async reply(text) { replies.push(text); return { id: { _serialized: 'r' } }; } };
}

test('handleHelp replies with all commands', async () => {
  const msg = fakeMsg();
  await handleHelp({ msg });
  const t = msg.replies[0];
  for (const cmd of ['!sync', '!broadcast', '!yes', '!cancel', '!resume', '!abort', '!grouptags', '!help']) {
    assert.ok(t.includes(cmd), `missing ${cmd}`);
  }
});

test('handleGroupTags replies with tag counts', async () => {
  const registry = { async getAllTags() { return { ai: 3, webinar: 1 }; } };
  const msg = fakeMsg();
  await handleGroupTags({ registry, msg });
  const t = msg.replies[0];
  assert.ok(t.includes('ai'));
  assert.ok(t.includes('3'));
  assert.ok(t.includes('webinar'));
});

test('handleGroupTags reports when no tags yet', async () => {
  const registry = { async getAllTags() { return {}; } };
  const msg = fakeMsg();
  await handleGroupTags({ registry, msg });
  assert.ok(msg.replies[0].toLowerCase().includes('belum ada') || msg.replies[0].includes('kosong'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/help.test.js`
Expected: FAIL — `Cannot find module '../src/commands/help'`.

- [ ] **Step 3: Write `src/commands/help.js`**

```js
const HELP_TEXT = [
  'Daftar perintah WA Broadcast Bot:',
  '',
  '!sync — Tarik semua grup terbaru ke Excel',
  '!broadcast !<tag> — (reply pesan konten) Buat rencana broadcast ke grup ber-tag',
  '!yes — (reply pesan rencana) Konfirmasi & mulai kirim',
  '!cancel — (reply pesan rencana) Batalkan rencana',
  '!resume — Lanjutkan broadcast yang tertunda',
  '!abort — Batalkan broadcast yang tertunda',
  '!grouptags — Lihat daftar tag & jumlah grup per tag',
  '!help — Tampilkan bantuan ini'
].join('\n');

async function handleHelp({ msg }) {
  await msg.reply(HELP_TEXT);
}

async function handleGroupTags({ registry, msg }) {
  const tags = await registry.getAllTags();
  const keys = Object.keys(tags);
  if (!keys.length) {
    await msg.reply('Belum ada tag. Jalankan !sync lalu isi kolom tag di Excel.');
    return;
  }
  const lines = keys.map(k => `- ${k}: ${tags[k]} grup`).sort();
  await msg.reply('Tag aktif:\n' + lines.join('\n'));
}

module.exports = { handleHelp, handleGroupTags };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/help.test.js`
Expected: PASS — 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/commands/help.js test/help.test.js
git commit -m "feat: add !help and !grouptags handlers"
```

---

### Task 16: WA Client Setup

**Files:**
- Create: `src/client.js`

**Interfaces:**
- Consumes: config (for `puppeteer`/auth dir; whatsapp-web.js defaults to `.wwebjs_auth`).
- Produces: `createClient()` → `{ client, ready }` where `client` is a whatsapp-web.js `Client` configured with `LocalAuth`, and `ready` is a Promise that resolves on the `ready` event (after QR scan or session restore). Prints QR to terminal via `qrcode-terminal` on the `qr` event.
- No unit test (thin WA wrapper; verified via manual run in Task 17).

- [ ] **Step 1: Write `src/client.js`**

```js
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

function createClient() {
  const client = new Client({
    authStrategy: new LocalAuth()
  });

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  client.on('qr', (qr) => {
    qrcode.generate(qr, { small: true });
  });

  client.on('ready', () => {
    console.log('Client is ready.');
    readyResolve();
  });

  client.on('auth_failure', (msg) => {
    console.error('Auth failure:', msg);
  });

  client.on('disconnected', (reason) => {
    console.warn('Disconnected:', reason);
  });

  return { client, ready };
}

module.exports = { createClient };
```

- [ ] **Step 2: Verify it loads without syntax errors**

Run: `node -e "require('./src/client.js'); console.log('ok')"`
Expected: prints `ok`.

- [ ] **Step 3: Commit**

```bash
git add src/client.js
git commit -m "feat: add whatsapp client setup with local auth and qr"
```

---

### Task 17: Entry Point (wire everything + dispatch + resume)

**Files:**
- Create: `src/index.js`

**Interfaces:**
- Consumes: all modules from Tasks 2-16.
- Produces: a runnable `npm start` that loads config, creates WA client + registry + db + planStore, wires `message` event to a dispatcher that: ignores non-owner, parses command, routes to the right handler. On `ready`, runs `notifyInterrupted`. No unit test (integration); manual verification via `npm start` and scanning QR.

- [ ] **Step 1: Write `src/index.js`**

```js
const path = require('path');
const { loadConfig } = require('./config');
const { createClient } = require('./client');
const { createRegistry } = require('./registry');
const { getDb } = require('./db');
const { isOwner } = require('./auth');
const { parseCommand } = require('./commands/parser');
const { PlanStore } = require('./commands/plans');
const { handleSync } = require('./commands/sync');
const { handleBroadcast } = require('./commands/broadcast');
const { handleYes, handleCancel, handleResume, handleAbort } = require('./commands/confirm');
const { handleHelp, handleGroupTags } = require('./commands/help');
const { notifyInterrupted } = require('./broadcast/resume');

async function main() {
  const configPath = path.join(__dirname, '..', 'config.json');
  const config = loadConfig(configPath);

  const { client, ready } = createClient();
  const registry = createRegistry(config);
  const db = getDb(path.join(__dirname, '..', config.db_path));
  const planStore = new PlanStore();

  client.on('message', async (msg) => {
    try {
      if (!isOwner(msg, config.owner_number)) return;
      const parsed = parseCommand(msg.body);
      if (!parsed) return;

      const ctx = { client, registry, db, config, msg, planStore };

      switch (parsed.command) {
        case '!sync':
          await handleSync(ctx);
          break;
        case '!broadcast':
          await handleBroadcast(ctx);
          break;
        case '!yes':
          await handleYes(ctx);
          break;
        case '!cancel':
          await handleCancel(ctx);
          break;
        case '!resume':
          await handleResume(ctx);
          break;
        case '!abort':
          await handleAbort(ctx);
          break;
        case '!grouptags':
          await handleGroupTags(ctx);
          break;
        case '!help':
          await handleHelp(ctx);
          break;
      }
    } catch (err) {
      console.error('Handler error:', err);
    }
  });

  await client.initialize();
  await ready;

  await notifyInterrupted({ client, db, owner: config.owner_number });
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Create `config.json` from the example**

Run: `Copy-Item config.example.json config.json`
Then edit `config.json` and replace `owner_number` with your real WhatsApp number in `@c.us` format (e.g. `628123456789@c.us`).

- [ ] **Step 3: Run all unit tests one final time**

Run: `npm test`
Expected: all tests pass (Tasks 2-15).

- [ ] **Step 4: Manual integration verification**

Run: `npm start`
Expected:
1. A QR code prints in the terminal.
2. Scan it with your phone (WhatsApp → Linked Devices).
3. Console prints `Client is ready.`
4. From your WhatsApp, send `!help` to yourself (or any chat from your number). Bot replies with the command list.
5. Send `!sync`. Bot replies with a sync summary; `data/groups.xlsx` is created. Open it and fill the `tag` column for at least one group (e.g. `test`).
6. Send a text message "test broadcast hello" in any chat. Reply to it with `!broadcast !test`. Bot replies with the plan listing the tagged group(s).
7. Reply to the plan with `!yes`. Bot replies progress `[1/N] ✓ <group>` then a final `Selesai: 1 terkirim, 0 gagal.` Confirm the group received the message.
8. (Resume) Stop the bot with Ctrl+C during a multi-group broadcast. Run `npm start` again. After `ready`, bot sends you a notification about the interrupted broadcast. Send `!resume` to continue.

- [ ] **Step 5: Commit**

```bash
git add src/index.js
git commit -m "feat: wire entry point with command dispatch and resume notification"
```

---

### Task 18: README.md (living document)

**Files:**
- Modify: `README.md` (replace skeleton from Task 1 with full content)

**Interfaces:**
- Consumes: the implemented feature set.
- Produces: a user-facing setup + interaction guide in Indonesian. Must be updated whenever setup, command list, interaction flow, config structure, or registry migration changes (per spec section 18).

- [ ] **Step 1: Write the full `README.md`**

```markdown
# WA Broadcast Bot

Bot WhatsApp untuk mengirim broadcast pesan ke grup secara otomatis berdasarkan tag. Berjalan di komputer Anda menggunakan akun WhatsApp Anda sendiri via WhatsApp Web.

## Prasyarat

- Node.js versi 18 atau lebih baru
- WhatsApp aktif di ponsel Anda (untuk scan QR pertama kali)
- Google Chrome terinstall (dibutuhkan oleh whatsapp-web.js / Puppeteer)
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
3. Edit `config.json`:
   - `owner_number`: nomor WhatsApp Anda dengan suffix `@c.us`, contoh `628123456789@c.us` (kode negara, tanpa tanda + atau spasi).
   - Field lain biarkan default.
4. Jalankan bot:
   ```
   npm start
   ```
5. QR code akan muncul di terminal. Buka WhatsApp di ponsel → Menu → Perangkat Tertaut → Tautkan perangkat → scan QR.
6. Setelah "Client is ready." muncul, kirim `!sync` dari WhatsApp Anda (ke akun sendiri / chat apa pun). Bot akan membuat file `data/groups.xlsx` berisi semua grup Anda.

## Menjalankan Bot

- Start: `npm start`
- Stop aman: tekan `Ctrl+C`. Jika sedang broadcast, gunakan `!abort` setelah restart agar tidak melanjutkan, atau biarkan `!resume` untuk melanjutkan.
- Session tersimpan di `.wwebjs_auth/` — Anda tidak perlu scan QR ulang kecuali session kedaluwarsa.

## Berinteraksi dengan Bot

Hanya nomor `owner_number` di config yang bisa memberi perintah. Pesan perintah dari nomor lain diabaikan.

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
├── .wwebjs_auth/     session WhatsApp (tidak di-commit)
├── config.json       config Anda (tidak di-commit)
├── config.example.json  template config
└── package.json
```

## Troubleshooting

- **QR tidak muncul**: pastikan terminal mendukung ANSI. Coba terminal lain (Windows Terminal / cmd / PowerShell).
- **`!sync` gagal: file terkunci**: tutup `data/groups.xlsx` di Excel lalu jalankan `!sync` lagi.
- **Beberapa grup gagal menerima**: Anda mungkin sudah keluar dari grup, atau grup sudah dihapus. Tercatat sebagai `failed` dalam ringkasan.
- **Session kedaluwarsa / diminta scan QR lagi**: normal jika WhatsApp memutus perangkat tertaut. Scan ulang QR.
- **Bot tidak merespons perintah**: pastikan `owner_number` di `config.json` benar (format `628xxx@c.us`) dan perintah dikirim dari nomor tersebut.

## Migrasi Excel -> Google Sheets (TODO)

Belum diimplementasikan. Saat dibutuhkan, bot akan mendukung backend Google Sheets tanpa mengubah perintah (lihat `docs/superpowers/specs/2026-08-04-wa-broadcast-design.md` bagian 19).
```

- [ ] **Step 2: Verify README references match implemented commands**

Run: `node -e "const fs=require('fs');const t=fs.readFileSync('README.md','utf8');const cmds=['!sync','!broadcast','!yes','!cancel','!resume','!abort','!grouptags','!help'];for(const c of cmds){if(!t.includes(c))throw new Error('README missing '+c)}console.log('README ok')"`
Expected: prints `README ok`.

- [ ] **Step 3: Run full test suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: write full setup and interaction guide"
```

---

## Self-Review Notes (filled by plan author after writing)

**Spec coverage check (section by section):**
- S2 Goals: reply-trigger (T13/T14), tag selection (T4/T13), text/image/document (T8/T10), send-as-new (T10), auto-sync (T4/T12), persistent queue (T3/T9), progress+summary (T9/T14), owner-only (T5/T17). ✓
- S3 Non-Goals: explicitly deferred; no tasks for them. ✓
- S4 User stories: setup (T1/T16/T17), tagging (T4/T12), broadcast (T13/T14), new group (T12), crash resume (T11/T14/T17). ✓
- S5 Architecture: client (T16), auth (T5), parser (T6), handlers (T12-T15), registry (T4), engine (T9), resume (T11), media (T8), db (T3). ✓
- S6 Registry interface: T4. ✓
- S7 Excel schema + upsert: T4 (syncGroups preserves tag, marks inactive). ✓
- S8 SQLite schema: T3. ✓
- S9 Command reference: T6 (parse) + T12-T15 (handlers) + T17 (dispatch). ✓
- S10 Broadcast flow: T13 (plan) + T14 (yes: download media, insert rows, run engine, progress, summary). ✓
- S11 Resume flow: T11 (notify) + T14 (handleResume/Abort). ✓
- S12 Media handling: T8 (download + type) + T10 (sendOne) + T14 (abort on download fail). ✓
- S13 Error handling: Excel lock retry (T12), send failure continue (T9), media fail abort (T14), non-owner ignore (T5/T17), no-reply-context (T13/T14), no-pending-plan (T14). ✓
- S14 Security & ban mitigation: owner-only (T5), send-as-new (T10), random delay (T9), LocalAuth (T16). ✓
- S15 Configuration: T2 (load+validate) + T1 (template). ✓
- S16 Folder structure: matches T1-T18 file lists. ✓
- S17 Dependencies: T1 installs all four. ✓
- S18 README living doc: T18. ✓
- S19 Future migration: stubbed in registry factory (T4) + README placeholder (T18). ✓
- S20 Decisions log: reflected throughout. ✓

**Placeholder scan:** No "TBD"/"TODO" in code steps. README has one intentional `TODO` for the future Sheets migration (matches spec S18/S19). ✓

**Type consistency:**
- `syncGroups` returns `{added, updated, inactive}` in T4, consumed in T12. ✓
- `getGroupsByTag` returns `[{id, name, tag, memberCount}]` in T4, consumed in T13. ✓
- `getAllTags` returns `{tag: count}` in T4, consumed in T15. ✓
- `runBroadcast` signature `{db, broadcastId, delayMin, delayMax, sendFn, onProgress}` in T9, called with same keys in T14. ✓
- `sendFn(b, item)` callback shape consistent in T9/T14/T10. ✓
- `PlanStore` methods consistent in T7/T13/T14. ✓
- `mediaType` returns `'text'|'image'|'document'` in T8, consumed in T14. ✓
- `downloadMedia(message, mediaDir, key)` returns `{filePath, mimetype, filename}` in T8, consumed in T14. ✓
- DB schema columns match between T3 (create) and T9/T14 (queries): `broadcasts.status/sent/failed/completed_at`, `broadcast_items.status/sent_at/error`. ✓
- `handleYes` accepts optional `sendFn` to enable unit testing without whatsapp-web.js (T14 tests pass `sendFn`); production path (T17) omits it so `sendOne` from T10 is used. ✓

No issues found requiring plan revision.
