const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { findInterruptedBroadcasts, notifyInterrupted } = require('../src/broadcast/resume');
const { getDb, resetDb } = require('../src/db');

function setupDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'res-')), 't.db');
  const db = getDb(p);
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES (?, 'in_progress', 'text', ?, ?, ?, 0, ?)`).run('ai', 'hi', 5, 2, new Date().toISOString());
  return { db, dbPath: p };
}

test('findInterruptedBroadcasts returns in_progress rows', () => {
  const { db } = setupDb();
  const list = findInterruptedBroadcasts(db);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].tag, 'ai');
  db.close();
  resetDb();
});

test('notifyInterrupted sends a message per interrupted broadcast', async () => {
  const { db } = setupDb();
  const sent = [];
  const fakeSock = { async sendMessage(to, content) { sent.push({ to, text: content.text }); } };
  await notifyInterrupted({ sock: fakeSock, db, owner: 'me@c.us' });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'me@c.us');
  assert.match(sent[0].text, /ai/);
  assert.match(sent[0].text, /2\/5/);
  db.close();
  resetDb();
});

test('notifyInterrupted sends nothing when no interrupted broadcasts', async () => {
  const { db } = setupDb();
  db.prepare("UPDATE broadcasts SET status='completed' WHERE 1=1").run();
  const sent = [];
  const fakeSock = { async sendMessage() { sent.push(true); } };
  await notifyInterrupted({ sock: fakeSock, db, owner: 'me@c.us' });
  assert.strictEqual(sent.length, 0);
  db.close();
  resetDb();
});
