const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { GroupRegistry } = require('./interface');

const SHEET_NAME = 'Groups';
const HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];

function parseTags(raw) {
  return String(raw || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

class ExcelRegistry extends GroupRegistry {
  constructor(filePath) {
    super();
    this.filePath = filePath;
  }

  async syncGroups(groups) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const wb = new ExcelJS.Workbook();
    if (fs.existsSync(this.filePath)) {
      await wb.xlsx.readFile(this.filePath);
    }

    const existing = {};
    const order = [];
    const oldWs = wb.getWorksheet(SHEET_NAME);
    if (oldWs) {
      const colMap = {};
      oldWs.getRow(1).eachCell((cell, colNumber) => { colMap[cell.value] = colNumber; });
      if (colMap.group_id) {
        for (let r = 2; r <= oldWs.rowCount; r++) {
          const row = oldWs.getRow(r);
          const gid = row.getCell(colMap.group_id).value;
          if (!gid || existing[gid]) continue;
          existing[gid] = {
            name: row.getCell(colMap.group_name).value,
            tag: row.getCell(colMap.tag).value || '',
            status: row.getCell(colMap.status).value,
            memberCount: row.getCell(colMap.member_count).value
          };
          order.push(gid);
        }
      }
      wb.removeWorksheet(oldWs.id);
    }

    const ws = wb.addWorksheet(SHEET_NAME);
    ws.addRow(HEADERS);

    const waMap = new Map(groups.map(g => [g.id, g]));
    const now = new Date().toISOString();
    let added = 0, updated = 0, inactive = 0;

    for (const gid of order) {
      const ex = existing[gid];
      if (waMap.has(gid)) {
        const g = waMap.get(gid);
        ws.addRow([gid, g.name, ex.tag, 'active', g.memberCount, now]);
        if (ex.name !== g.name) updated++;
      } else {
        const wasActive = ex.status === 'active';
        ws.addRow([gid, ex.name, ex.tag, wasActive ? 'inactive' : (ex.status || 'inactive'), ex.memberCount, now]);
        if (wasActive) inactive++;
      }
    }

    for (const g of groups) {
      if (existing[g.id]) continue;
      ws.addRow([g.id, g.name, '', 'active', g.memberCount, now]);
      added++;
    }

    await wb.xlsx.writeFile(this.filePath);
    return { added, updated, inactive };
  }

  async _readAll() {
    if (!fs.existsSync(this.filePath)) return [];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(this.filePath);
    const ws = wb.getWorksheet(SHEET_NAME);
    if (!ws) return [];
    const colMap = {};
    ws.getRow(1).eachCell((cell, colNumber) => { colMap[cell.value] = colNumber; });
    const rows = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const gid = row.getCell(colMap.group_id).value;
      if (!gid) continue;
      rows.push({
        group_id: gid,
        group_name: row.getCell(colMap.group_name).value,
        tag: row.getCell(colMap.tag).value || '',
        status: row.getCell(colMap.status).value,
        member_count: row.getCell(colMap.member_count).value
      });
    }
    return rows;
  }

  async getGroupsByTag(tag) {
    const want = String(tag).trim().toLowerCase();
    const rows = await this._readAll();
    return rows
      .filter(r => r.status === 'active')
      .filter(r => parseTags(r.tag).includes(want))
      .map(r => ({ id: r.group_id, name: r.group_name, tag: r.tag, memberCount: r.member_count }));
  }

  async getAllTags() {
    const rows = await this._readAll();
    const counts = {};
    for (const r of rows) {
      if (r.status !== 'active') continue;
      for (const t of parseTags(r.tag)) counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }
}

module.exports = { ExcelRegistry };
