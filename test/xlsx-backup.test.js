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
