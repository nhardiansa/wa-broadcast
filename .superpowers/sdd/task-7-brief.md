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

