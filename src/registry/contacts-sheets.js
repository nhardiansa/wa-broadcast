const { ContactsRegistry } = require('./contacts-interface');
const { normalizeNumber } = require('./phone');

const TIMEOUT_MS = 30000;
const DEFAULT_SHEET_NAME = 'Personal Broadcast Contacts';

class SheetsContactsRegistry extends ContactsRegistry {
  constructor({ webappUrl, secret, sheetName = DEFAULT_SHEET_NAME, timeoutMs = TIMEOUT_MS }) {
    super();
    this.webappUrl = webappUrl;
    this.secret = secret;
    this.sheetName = sheetName;
    this.timeoutMs = timeoutMs;
  }

  async _post(action, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, secret: this.secret, sheet: this.sheetName, ...payload }),
        signal: controller.signal
      });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async readContacts() {
    const res = await this._post('getContacts', {});
    if (!res || !res.ok) {
      throw new Error(`Google Sheets getContacts failed: ${(res && res.error) || 'unknown error'}`);
    }
    const rows = Array.isArray(res.rows) ? res.rows : [];
    return {
      rows: rows.map(r => ({
        raw_number: String(r.contact_number ?? ''),
        name: String(r.contact_name ?? '').trim(),
        row: r.row
      })),
      missingSheet: false
    };
  }

  async _deliver(action, updates) {
    const res = await this._post(action, { updates });
    if (!res || !res.ok) {
      throw new Error(`Google Sheets ${action} failed: ${(res && res.error) || 'unknown error'}`);
    }
    return {
      updated: Number(res.updated) || 0,
      missing: Array.isArray(res.missing) ? res.missing : []
    };
  }

  async writeDelivery(updates) {
    const payload = (updates || [])
      .map(u => ({ number: normalizeNumber(u.number), status_delivery: String(u.status ?? '') }))
      .filter(u => u.number);
    return this._deliver('updateDelivery', payload);
  }

  async clearDelivery(rows) {
    const payload = (rows || [])
      .map(r => ({ number: normalizeNumber(r.number), status_delivery: '' }))
      .filter(r => r.number);
    return this._deliver('clearDelivery', payload);
  }
}

module.exports = { SheetsContactsRegistry };
