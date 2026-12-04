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

const LEGACY_SQL = `
CREATE TABLE broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL,
  status TEXT NOT NULL,
  content_type TEXT NOT NULL,
  content_text TEXT,
  media_cache_path TEXT,
  media_mimetype TEXT,
  media_filename TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  replied_message_id TEXT,
  created_at TEXT,
  completed_at TEXT
);
`;

function legacyDb() {
  const Database = require('better-sqlite3');
  const p = tmpDb();
  const db = new Database(p);
  db.exec(LEGACY_SQL);
  db.prepare("INSERT INTO broadcasts (tag, status, content_type, total, sent, failed) VALUES ('ai', 'completed', 'text', 1, 1, 0)").run();
  return { db, path: p };
}

test('ensureColumn adds target_type to legacy database', () => {
  const { db, path: p } = legacyDb();
  const cols = db.prepare('PRAGMA table_info(broadcasts)').all().map(c => c.name);
  assert.ok(!cols.includes('target_type'));

  const { initSchema } = require('../src/db/schema');
  initSchema(db);

  const after = db.prepare('PRAGMA table_info(broadcasts)').all();
  assert.ok(after.some(c => c.name === 'target_type'));
  db.close();

  resetDb();
  const reopened = getDb(p);
  const cols2 = reopened.prepare('PRAGMA table_info(broadcasts)').all().map(c => c.name);
  assert.ok(cols2.includes('target_type'));
  reopened.close();
  resetDb();
});

test('legacy rows read as target_type = group', () => {
  const { db } = legacyDb();
  const { initSchema } = require('../src/db/schema');
  initSchema(db);
  const rows = db.prepare('SELECT tag, target_type FROM broadcasts').all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].target_type, 'group');
  db.close();
  resetDb();
});

test('second initSchema call changes nothing', () => {
  const { db } = legacyDb();
  const { initSchema } = require('../src/db/schema');
  initSchema(db);
  const before = db.prepare('PRAGMA table_info(broadcasts)').all();
  assert.doesNotThrow(() => initSchema(db));
  const after = db.prepare('PRAGMA table_info(broadcasts)').all();
  assert.deepStrictEqual(after, before);
  db.close();
  resetDb();
});

test('ensureColumn is a no-op when column already exists', () => {
  resetDb();
  const db = getDb(tmpDb());
  const { ensureColumn } = require('../src/db/schema');
  const before = db.prepare('PRAGMA table_info(broadcasts)').all();
  assert.doesNotThrow(() => ensureColumn(db, 'broadcasts', 'target_type', "TEXT NOT NULL DEFAULT 'group'"));
  assert.deepStrictEqual(db.prepare('PRAGMA table_info(broadcasts)').all(), before);
  db.close();
  resetDb();
});

test('new database has target_type column', () => {
  resetDb();
  const db = getDb(tmpDb());
  const cols = db.prepare('PRAGMA table_info(broadcasts)').all().map(c => c.name);
  assert.ok(cols.includes('target_type'));
  db.close();
  resetDb();
});

test('item status sending accepted without schema change', () => {
  resetDb();
  const db = getDb(tmpDb());
  const res = db.prepare(
    "INSERT INTO broadcasts (tag, status, content_type, total, sent, failed) VALUES ('', 'in_progress', 'text', 1, 0, 0)"
  ).run();
  assert.doesNotThrow(() => db.prepare(
    "INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, 'sending')"
  ).run(res.lastInsertRowid, '6281@s.whatsapp.net', 'Budi'));
  const item = db.prepare('SELECT status FROM broadcast_items').get();
  assert.strictEqual(item.status, 'sending');
  db.close();
  resetDb();
});
