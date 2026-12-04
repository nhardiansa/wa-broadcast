const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ExcelRegistry } = require('../src/registry/excel');
const { ExcelContactsRegistry } = require('../src/registry/contacts-excel');
const { SheetsContactsRegistry } = require('../src/registry/contacts-sheets');
const { createRegistry, createContactsRegistry, backendLabel } = require('../src/registry');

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

test('createRegistry sets backupFile null when groups_file missing', () => {  const reg = createRegistry({
    registry_backend: 'sheets', sheets_webapp_url: 'u', sheets_secret: 's'.repeat(20), groups_cache_file: 'c.json'
  });
  assert.strictEqual(reg.backupFile, null);
});

test('backendLabel returns Excel for excel and Google Sheets for sheets', () => {
  assert.strictEqual(backendLabel({ registry_backend: 'excel' }), 'Excel');
  assert.strictEqual(backendLabel({ registry_backend: 'sheets' }), 'Google Sheets');
});

test('createContactsRegistry returns Excel backend with configured sheet name', () => {
  const reg = createContactsRegistry({
    registry_backend: 'excel',
    groups_file: 'data/groups.xlsx',
    contacts_sheet_name: 'Kontak Panitia'
  });
  assert.ok(reg instanceof ExcelContactsRegistry);
  assert.strictEqual(reg.sheetName, 'Kontak Panitia');
  assert.strictEqual(reg.filePath, 'data/groups.xlsx');
});

test('createContactsRegistry returns Sheets backend with configured sheet name', () => {
  const reg = createContactsRegistry({
    registry_backend: 'sheets',
    sheets_webapp_url: 'u',
    sheets_secret: 's'.repeat(20),
    contacts_sheet_name: 'Kontak Panitia'
  });
  assert.ok(reg instanceof SheetsContactsRegistry);
  assert.strictEqual(reg.sheetName, 'Kontak Panitia');
  assert.strictEqual(reg.webappUrl, 'u');
});

test('createContactsRegistry defaults the sheet name', () => {
  const reg = createContactsRegistry({ registry_backend: 'excel', groups_file: 'g.xlsx' });
  assert.strictEqual(reg.sheetName, 'Personal Broadcast Contacts');
});

test('createContactsRegistry throws for unknown backend', () => {
  assert.throws(() => createContactsRegistry({ registry_backend: 'csv' }), /Unknown registry_backend/);
});
