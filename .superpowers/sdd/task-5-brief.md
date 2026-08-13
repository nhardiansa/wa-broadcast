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

