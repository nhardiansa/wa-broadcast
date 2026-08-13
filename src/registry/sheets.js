const fs = require('fs');
const path = require('path');
const { GroupRegistry } = require('./interface');
const { writeXlsxBackup } = require('./xlsx-backup');

const TIMEOUT_MS = 30000;

function parseTags(raw) {
  return String(raw || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

class SheetsRegistry extends GroupRegistry {
  constructor({ webappUrl, secret, cacheFile, backupFile = null }) {
    super();
    this.webappUrl = webappUrl;
    this.secret = secret;
    this.cacheFile = cacheFile;
    this.backupFile = backupFile;
  }

  async _post(action, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(this.webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
        signal: controller.signal
      });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  _readCache() {
    if (!fs.existsSync(this.cacheFile)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      return Array.isArray(parsed.rows) ? parsed.rows : [];
    } catch {
      return [];
    }
  }

  _writeCache(rows) {
    const dir = path.dirname(this.cacheFile);
    fs.mkdirSync(dir, { recursive: true });
    const data = { synced_at: new Date().toISOString(), rows };
    fs.writeFileSync(this.cacheFile, JSON.stringify(data, null, 2));
  }

  async syncGroups(groups) {
    const res = await this._post('sync', { secret: this.secret, groups });
    if (!res || !res.ok) {
      throw new Error(`Google Sheets sync failed: ${(res && res.error) || 'unknown error'}`);
    }
    const rows = (res && res.rows) || [];
    this._writeCache(rows);
    let backupError = undefined;
    if (this.backupFile) {
      try {
        await writeXlsxBackup(this.backupFile, rows);
      } catch (err) {
        backupError = err.message;
      }
    }
    return {
      added: (res && res.added) || 0,
      updated: (res && res.updated) || 0,
      inactive: (res && res.inactive) || 0,
      backupError
    };
  }

  async migrate(rows) {
    const res = await this._post('migrate', { secret: this.secret, rows });
    if (!res || !res.ok) {
      throw new Error(`Google Sheets migrate failed: ${(res && res.error) || 'unknown error'}`);
    }
    const out = (res && res.rows) || [];
    if (out.length === 0) {
      throw new Error('Google Sheets migrate returned no rows');
    }
    this._writeCache(out);
    let backupError = undefined;
    if (this.backupFile) {
      try {
        await writeXlsxBackup(this.backupFile, out);
      } catch (err) {
        backupError = err.message;
      }
    }
    return { count: out.length, backupError };
  }

  async getGroupsByTag(tag) {
    const want = String(tag).trim().toLowerCase();
    const rows = this._readCache();
    return rows
      .filter(r => r.status === 'active')
      .filter(r => parseTags(r.tag).includes(want))
      .map(r => ({ id: r.group_id, name: r.group_name, tag: r.tag, memberCount: r.member_count }));
  }

  async getAllTags() {
    const rows = this._readCache();
    const counts = {};
    for (const r of rows) {
      if (r.status !== 'active') continue;
      for (const t of parseTags(r.tag)) counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }
}

module.exports = { SheetsRegistry };
