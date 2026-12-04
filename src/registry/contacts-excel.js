const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { ContactsRegistry } = require('./contacts-interface');
const { normalizeNumber } = require('./phone');

const DEFAULT_SHEET_NAME = 'Personal Broadcast Contacts';
const NUMBER_HEADER = 'contact_number';
const NAME_HEADER = 'contact_name';
const STATUS_HEADER = 'status_delivery';

function headerMap(ws) {
  const map = {};
  ws.getRow(1).eachCell((cell, colNumber) => {
    const key = String(cell.value ?? '').trim();
    if (key) map[key] = colNumber;
  });
  return map;
}

function describeLock(err, filePath) {
  if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
    return `File Excel "${filePath}" sedang dikunci atau tidak dapat ditulis (${err.code}). Tutup file di Excel lalu coba lagi.`;
  }
  return err;
}

class ExcelContactsRegistry extends ContactsRegistry {
  constructor(filePath, { sheetName = DEFAULT_SHEET_NAME } = {}) {
    super();
    this.filePath = filePath;
    this.sheetName = sheetName;
  }

  async readContacts() {
    if (!fs.existsSync(this.filePath)) return { rows: [], missingSheet: true };
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.readFile(this.filePath);
    } catch (err) {
      throw describeLock(err, this.filePath);
    }
    const ws = wb.getWorksheet(this.sheetName);
    if (!ws) return { rows: [], missingSheet: true };

    const cols = headerMap(ws);
    if (!cols[NUMBER_HEADER]) {
      throw new Error(`Worksheet "${this.sheetName}" tidak memiliki kolom ${NUMBER_HEADER}.`);
    }

    const rows = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const raw = row.getCell(cols[NUMBER_HEADER]).value;
      if (raw === null || raw === undefined || String(raw).trim() === '') continue;
      rows.push({
        raw_number: String(raw),
        name: cols[NAME_HEADER] ? String(row.getCell(cols[NAME_HEADER]).value ?? '').trim() : '',
        row: r
      });
    }
    return { rows, missingSheet: false };
  }

  async _applyStatus(targets) {
    const wanted = targets instanceof Map ? targets : new Map(targets);
    if (wanted.size === 0) return { updated: 0, missing: [] };
    if (!fs.existsSync(this.filePath)) {
      return { updated: 0, missing: [...wanted.keys()] };
    }

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.readFile(this.filePath);
    } catch (err) {
      throw describeLock(err, this.filePath);
    }
    const ws = wb.getWorksheet(this.sheetName);
    if (!ws) return { updated: 0, missing: [...wanted.keys()] };

    const cols = headerMap(ws);
    if (!cols[NUMBER_HEADER]) {
      throw new Error(`Worksheet "${this.sheetName}" tidak memiliki kolom ${NUMBER_HEADER}.`);
    }
    if (!cols[STATUS_HEADER]) {
      throw new Error(`Worksheet "${this.sheetName}" tidak memiliki kolom ${STATUS_HEADER}.`);
    }

    let updated = 0;
    const matched = new Set();
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const normalized = normalizeNumber(row.getCell(cols[NUMBER_HEADER]).value);
      if (!normalized || !wanted.has(normalized)) continue;
      row.getCell(cols[STATUS_HEADER]).value = wanted.get(normalized);
      updated++;
      matched.add(normalized);
    }

    const missing = [...wanted.keys()].filter(n => !matched.has(n));
    if (updated > 0) {
      try {
        await wb.xlsx.writeFile(this.filePath);
      } catch (err) {
        throw describeLock(err, this.filePath);
      }
    }
    return { updated, missing };
  }

  async writeDelivery(updates) {
    const targets = new Map();
    for (const u of updates || []) {
      const n = normalizeNumber(u.number);
      if (n) targets.set(n, String(u.status ?? ''));
    }
    return this._applyStatus(targets);
  }

  async clearDelivery(rows) {
    const targets = new Map();
    for (const r of rows || []) {
      const n = normalizeNumber(r.number);
      if (n) targets.set(n, '');
    }
    return this._applyStatus(targets);
  }
}

module.exports = { ExcelContactsRegistry, DEFAULT_SHEET_NAME, describeLock };
