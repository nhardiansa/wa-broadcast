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
