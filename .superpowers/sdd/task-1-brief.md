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

