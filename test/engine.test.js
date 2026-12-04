const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { runBroadcast, randomDelay, sleep } = require('../src/broadcast/engine');
const { getDb, resetDb } = require('../src/db');

function setupDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'eng-')), 't.db');
  const db = getDb(p);
  const ins = db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES (?, 'in_progress', 'text', ?, ?, 0, 0, ?)`);
  const res = ins.run('ai', 'hello', 3, new Date().toISOString());
  const bid = res.lastInsertRowid;
  const itemStmt = db.prepare("INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, 'pending')");
  itemStmt.run(bid, 'g1@g.us', 'Grup 1');
  itemStmt.run(bid, 'g2@g.us', 'Grup 2');
  itemStmt.run(bid, 'g3@g.us', 'Grup 3');
  return { db, bid, dbPath: p };
}

test('randomDelay within range', () => {
  for (let i = 0; i < 20; i++) {
    const d = randomDelay(1, 5);
    assert.ok(d >= 1 && d <= 5);
  }
});

test('sleep resolves', async () => {
  await sleep(10);
  assert.ok(true);
});

test('runBroadcast sends all items and marks completed', async () => {
  const { db, bid, dbPath } = setupDb();
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onProgress: async () => {}
  });
  assert.deepStrictEqual(calls, ['g1@g.us', 'g2@g.us', 'g3@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 3);
  assert.strictEqual(b.failed, 0);
  db.close();
  resetDb();
});

test('runBroadcast marks failed and continues', async () => {
  const { db, bid } = setupDb();
  let n = 0;
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { n++; if (n === 2) throw new Error('boom'); },
    onProgress: async () => {}
  });
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.sent, 2);
  assert.strictEqual(b.failed, 1);
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id=? ORDER BY id').all(bid);
  assert.strictEqual(items[1].status, 'failed');
  assert.strictEqual(items[1].error, 'boom');
  db.close();
  resetDb();
});

test('runBroadcast onProgress receives ok and error info with delayNext/isLast', async () => {
  const { db, bid } = setupDb();
  const events = [];
  let n = 0;
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { n++; if (n === 3) throw new Error('x'); },
    onProgress: async (info) => events.push(info)
  });
  assert.strictEqual(events[0].ok, true);
  assert.strictEqual(events[1].ok, true);
  assert.strictEqual(events[2].ok, false);
  assert.strictEqual(events[2].error, 'x');
  assert.strictEqual(events[0].isLast, false);
  assert.strictEqual(events[0].delayNext, 0);
  assert.strictEqual(events[1].delayNext, 0);
  assert.strictEqual(events[2].isLast, true);
  assert.strictEqual(events[2].delayNext, null);
  db.close();
  resetDb();
});

test('runBroadcast sets delayNext within range for non-last items', async () => {
  const { db, bid } = setupDb();
  const events = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 2, delayMax: 5,
    sendFn: async () => {},
    onProgress: async (info) => events.push(info)
  });
  for (const e of events) {
    if (e.isLast) {
      assert.strictEqual(e.delayNext, null);
    } else {
      assert.ok(e.delayNext >= 2 && e.delayNext <= 5, `delayNext ${e.delayNext} out of range`);
    }
  }
  db.close();
  resetDb();
});

test('runBroadcast resumes from existing sent count (skips done items)', async () => {
  const { db, bid } = setupDb();
  db.prepare("UPDATE broadcast_items SET status='sent' WHERE group_id=?").run('g1@g.us');
  db.prepare('UPDATE broadcasts SET sent=1 WHERE id=?').run(bid);
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onProgress: async () => {}
  });
  assert.deepStrictEqual(calls, ['g2@g.us', 'g3@g.us']);
  db.close();
  resetDb();
});

test('runBroadcast calls onItemDone after SQLite update and before onProgress', async () => {
  const { db, bid } = setupDb();
  const events = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async () => {},
    onItemDone: async ({ item, ok, error }) => {
      const row = db.prepare('SELECT status FROM broadcast_items WHERE id=?').get(item.id);
      events.push({ name: item.group_name, ok, error, statusAtCallback: row.status });
    },
    onProgress: async (info) => events.push({ progress: info.group })
  });
  assert.deepStrictEqual(events.map(e => e.name || e.progress), ['Grup 1', 'Grup 1', 'Grup 2', 'Grup 2', 'Grup 3', 'Grup 3']);
  assert.strictEqual(events[0].statusAtCallback, 'sent');
  assert.strictEqual(events[0].ok, true);
  db.close();
  resetDb();
});

test('runBroadcast marks item failed and passes the error to onItemDone', async () => {
  const { db, bid } = setupDb();
  const done = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async () => { throw new Error('timeout'); },
    onItemDone: async (info) => done.push(info)
  });
  assert.strictEqual(done.length, 3);
  assert.strictEqual(done[0].ok, false);
  assert.strictEqual(done[0].error, 'timeout');
  db.close();
  resetDb();
});

test('runBroadcast keeps going when onProgress or onItemDone throws', async () => {
  const { db, bid } = setupDb();
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onItemDone: async () => { throw new Error('write-back down'); },
    onProgress: async () => { throw new Error('reply down'); }
  });
  assert.deepStrictEqual(calls, ['g1@g.us', 'g2@g.us', 'g3@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 3);
  db.close();
  resetDb();
});

test('runBroadcast leaves a leftover sending item untouched and does not resend it', async () => {
  const { db, bid } = setupDb();
  db.prepare("UPDATE broadcast_items SET status='sending' WHERE group_id=?").run('g2@g.us');
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); }
  });
  assert.deepStrictEqual(calls, ['g1@g.us', 'g3@g.us']);
  const item = db.prepare("SELECT status FROM broadcast_items WHERE group_id=?").get('g2@g.us');
  assert.strictEqual(item.status, 'sending');
  db.close();
  resetDb();
});

test('runBroadcast stops sending when the broadcast is aborted mid-run', async () => {
  const { db, bid } = setupDb();
  const calls = [];
  await runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async (b, item) => { calls.push(item.group_id); },
    onItemDone: async () => {
      if (calls.length === 1) {
        db.prepare("UPDATE broadcasts SET status='aborted' WHERE id=?").run(bid);
      }
    }
  });
  assert.deepStrictEqual(calls, ['g1@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(bid);
  assert.strictEqual(b.status, 'aborted');
  db.close();
  resetDb();
});

test('runBroadcast rejects a second engine while one is running', async () => {
  const { db, bid } = setupDb();
  let release;
  const gate = new Promise(r => { release = r; });
  const first = runBroadcast({
    db, broadcastId: bid, delayMin: 0, delayMax: 0,
    sendFn: async () => { await gate; }
  });
  await new Promise(r => setTimeout(r, 10));
  await assert.rejects(
    () => runBroadcast({ db, broadcastId: bid, delayMin: 0, delayMax: 0, sendFn: async () => {} }),
    /Masih ada broadcast/
  );
  release();
  await first;
  db.close();
  resetDb();
});
