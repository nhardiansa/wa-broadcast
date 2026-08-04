const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { getDb, resetDb } = require('../src/db');

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-'));
  return path.join(dir, 'test.db');
}

test('getDb creates file and schema', () => {
  resetDb();
  const p = tmpDb();
  const db = getDb(p);
  assert.ok(fs.existsSync(p));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  assert.ok(tables.includes('broadcasts'));
  assert.ok(tables.includes('broadcast_items'));
  assert.ok(tables.includes('media_cache'));
  db.close();
  resetDb();
});

test('getDb returns same singleton for same path', () => {
  resetDb();
  const p = tmpDb();
  const a = getDb(p);
  const b = getDb(p);
  assert.strictEqual(a, b);
  a.close();
  resetDb();
});

test('schema is idempotent', () => {
  resetDb();
  const p = tmpDb();
  const db = getDb(p);
  const { initSchema } = require('../src/db/schema');
  assert.doesNotThrow(() => initSchema(db));
  db.close();
  resetDb();
});
