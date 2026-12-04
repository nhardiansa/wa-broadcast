const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EMPTY_STATS = { total: 0, valid: 0, duplicates: 0, invalid: 0 };

function revisionOf(rows) {
  const numbers = (Array.isArray(rows) ? rows : [])
    .map(r => (r && typeof r === 'object' ? r.number : r))
    .filter(Boolean)
    .map(String)
    .sort();
  const hash = crypto.createHash('sha1').update(numbers.join('\n')).digest('hex');
  return `sha1:${hash}`;
}

function read(cacheFile) {
  if (!cacheFile || !fs.existsSync(cacheFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function write(cacheFile, { rows = [], invalid = [], stale = false, stats = null, syncedAt = null } = {}) {
  const dir = path.dirname(cacheFile);
  fs.mkdirSync(dir, { recursive: true });
  const data = {
    synced_at: syncedAt || new Date().toISOString(),
    revision: revisionOf(rows),
    stale: Boolean(stale),
    rows,
    invalid,
    stats: stats || EMPTY_STATS
  };
  fs.writeFileSync(cacheFile, JSON.stringify(data, null, 2));
  return data;
}

function markStale(cacheFile) {
  const current = read(cacheFile);
  if (!current) return null;
  const data = { ...current, stale: true };
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(data, null, 2));
  return data;
}

module.exports = { read, write, revisionOf, markStale };
