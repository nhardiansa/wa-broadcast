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

