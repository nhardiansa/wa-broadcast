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
