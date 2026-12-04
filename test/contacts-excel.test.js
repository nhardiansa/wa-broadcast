const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const ExcelJS = require('exceljs');
const { ExcelContactsRegistry, DEFAULT_SHEET_NAME } = require('../src/registry/contacts-excel');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cxl-')), 'groups.xlsx');
}

async function build(filePath, headers, rows, { extraSheet = null } = {}) {
  const wb = new ExcelJS.Workbook();
  if (headers) {
    const ws = wb.addWorksheet(DEFAULT_SHEET_NAME);
    ws.addRow(headers);
    for (const r of rows) ws.addRow(r);
  }
  if (extraSheet) wb.addWorksheet(extraSheet);
  await wb.xlsx.writeFile(filePath);
}

async function readSheet(filePath) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.getWorksheet(DEFAULT_SHEET_NAME);
  const out = [];
  for (let r = 1; r <= ws.rowCount; r++) {
    out.push(ws.getRow(r).values.slice(1));
  }
  return out;
}

const HEADERS = ['contact_number', 'contact_name', 'status_delivery'];

test('readContacts matches headers by name, not position', async () => {
  const p = tmpFile();
  await build(p, ['status_delivery', 'notes', 'contact_name', 'contact_number'], [
    ['', 'catatan A', 'Budi', '081234567890'],
    ['', 'catatan B', '', '628123456791']
  ]);
  const reg = new ExcelContactsRegistry(p);
  const { rows, missingSheet } = await reg.readContacts();
  assert.strictEqual(missingSheet, false);
  assert.deepStrictEqual(rows.map(r => [r.raw_number, r.name, r.row]), [
    ['081234567890', 'Budi', 2],
    ['628123456791', '', 3]
  ]);
});

test('readContacts reports missingSheet without creating it', async () => {
  const p = tmpFile();
  await build(p, null, [], { extraSheet: 'Groups' });
  const reg = new ExcelContactsRegistry(p);
  const res = await reg.readContacts();
  assert.deepStrictEqual(res, { rows: [], missingSheet: true });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(p);
  assert.strictEqual(wb.getWorksheet(DEFAULT_SHEET_NAME), undefined);
});

test('readContacts returns empty when file absent', async () => {
  const reg = new ExcelContactsRegistry(tmpFile());
  const res = await reg.readContacts();
  assert.deepStrictEqual(res, { rows: [], missingSheet: true });
});

test('readContacts skips rows without a number and keeps invalid ones raw', async () => {
  const p = tmpFile();
  await build(p, HEADERS, [
    ['', 'Tanpa nomor', ''],
    ['12ab', 'Rusak', ''],
    ['081234567890', 'Budi', '']
  ]);
  const { rows } = await new ExcelContactsRegistry(p).readContacts();
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].raw_number, '12ab');
  assert.strictEqual(rows[1].raw_number, '081234567890');
});

test('writeDelivery updates only status_delivery and preserves owner columns', async () => {
  const p = tmpFile();
  await build(p, ['contact_number', 'contact_name', 'status_delivery', 'catatan_owner'], [
    ['081234567890', 'Budi', '', 'jangan diubah'],
    ['081234567891', 'Sari', '', 'tetap']
  ]);
  const res = await new ExcelContactsRegistry(p).writeDelivery([{ number: '6281234567890', status: '✅' }]);
  assert.deepStrictEqual(res, { updated: 1, missing: [] });

  const grid = await readSheet(p);
  assert.deepStrictEqual(grid[1], ['081234567890', 'Budi', '✅', 'jangan diubah']);
  assert.deepStrictEqual(grid[2], ['081234567891', 'Sari', '', 'tetap']);
});

test('writeDelivery updates every duplicate row with the same number', async () => {
  const p = tmpFile();
  await build(p, HEADERS, [
    ['081234567890', 'Budi', ''],
    ['6281234567890', 'Budi (dup)', ''],
    ['081234567891', 'Sari', '']
  ]);
  const res = await new ExcelContactsRegistry(p).writeDelivery([{ number: '081234567890', status: '✅' }]);
  assert.strictEqual(res.updated, 2);
  const grid = await readSheet(p);
  assert.strictEqual(grid[1][2], '✅');
  assert.strictEqual(grid[2][2], '✅');
  assert.strictEqual(grid[3][2], '');
});

test('writeDelivery reports missing numbers', async () => {
  const p = tmpFile();
  await build(p, HEADERS, [['081234567890', 'Budi', '']]);
  const res = await new ExcelContactsRegistry(p).writeDelivery([
    { number: '081234567890', status: '✅' },
    { number: '081299999999', status: '❌' }
  ]);
  assert.strictEqual(res.updated, 1);
  assert.deepStrictEqual(res.missing, ['6281299999999']);
});

test('clearDelivery writes an empty string', async () => {
  const p = tmpFile();
  await build(p, HEADERS, [
    ['081234567890', 'Budi', '✅'],
    ['081234567891', 'Sari', '❌']
  ]);
  const res = await new ExcelContactsRegistry(p).clearDelivery([{ number: '6281234567890' }]);
  assert.deepStrictEqual(res, { updated: 1, missing: [] });
  const grid = await readSheet(p);
  assert.strictEqual(grid[1][2], '');
  assert.strictEqual(grid[2][2], '❌');
});

test('clearDelivery reports missing when sheet is absent', async () => {
  const p = tmpFile();
  await build(p, null, [], { extraSheet: 'Groups' });
  const res = await new ExcelContactsRegistry(p).clearDelivery([{ number: '6281234567890' }]);
  assert.deepStrictEqual(res, { updated: 0, missing: ['6281234567890'] });
});

test('writeDelivery throws a clear error when status column is absent', async () => {
  const p = tmpFile();
  await build(p, ['contact_number', 'contact_name'], [['081234567890', 'Budi']]);
  await assert.rejects(
    () => new ExcelContactsRegistry(p).writeDelivery([{ number: '081234567890', status: '✅' }]),
    /status_delivery/
  );
});

test('custom sheet name is honoured', async () => {
  const p = tmpFile();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Kontak Panitia');
  ws.addRow(HEADERS);
  ws.addRow(['081234567890', 'Budi', '']);
  await wb.xlsx.writeFile(p);

  const res = await new ExcelContactsRegistry(p, { sheetName: 'Kontak Panitia' }).readContacts();
  assert.strictEqual(res.missingSheet, false);
  assert.strictEqual(res.rows.length, 1);
});

test('describeLock explains EBUSY clearly', () => {
  const { describeLock } = require('../src/registry/contacts-excel');
  const msg = describeLock({ code: 'EBUSY' }, 'data/groups.xlsx');
  assert.match(msg, /dikunci/);
  assert.match(msg, /data\/groups\.xlsx/);
  assert.match(msg, /EBUSY/);
});
