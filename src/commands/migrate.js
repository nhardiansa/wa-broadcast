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
