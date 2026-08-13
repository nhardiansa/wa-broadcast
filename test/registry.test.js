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

test('syncGroups compacts stray empty rows and appends new groups contiguously', async () => {
  const f = tmpFile();
  const reg = new ExcelRegistry(f);
  await reg.syncGroups([
    { id: 'g1@g.us', name: 'A', memberCount: 1 },
    { id: 'g2@g.us', name: 'B', memberCount: 1 }
  ]);

  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('Groups');
  ws.getRow(100); // inflate spared rowCount like an Excel-edit artifact
  await wb.xlsx.writeFile(f);

  const r = await reg.syncGroups([
    { id: 'g1@g.us', name: 'A', memberCount: 1 },
    { id: 'g2@g.us', name: 'B', memberCount: 1 },
    { id: 'g3@g.us', name: 'C', memberCount: 1 }
  ]);
  assert.strictEqual(r.added, 1);

  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.readFile(f);
  const ws2 = wb2.getWorksheet('Groups');
  assert.strictEqual(ws2.actualRowCount, 4);
  assert.strictEqual(ws2.rowCount, 4);
  assert.strictEqual(ws2.getRow(2).getCell(1).value, 'g1@g.us');
  assert.strictEqual(ws2.getRow(3).getCell(1).value, 'g2@g.us');
  assert.strictEqual(ws2.getRow(4).getCell(1).value, 'g3@g.us');
});
