const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { handleYes, handleCancel, handleResume, handleAbort } = require('../src/commands/confirm');
const { PlanStore } = require('../src/commands/plans');
const { getDb, resetDb } = require('../src/db');

function fakeMsg(body, opts = {}) {
  const replies = [];
  return {
    body,
    from: 'me@c.us',
    hasQuotedMsg: !!opts.quotedId,
    async getQuotedMessage() { return { id: { _serialized: opts.quotedId } }; },
    async reply(text) { replies.push(text); return { id: { _serialized: 'r' + replies.length } }; },
    replies
  };
}

function setupPlan(planStore, opts = {}) {
  const plan = planStore.create({
    owner: 'me@c.us',
    contentMessage: { id: { _serialized: 'content1' }, type: 'chat', body: 'hello', async downloadMedia() { return null; } },
    groups: [{ id: 'g1@g.us', name: 'Grup 1', memberCount: 1 }, { id: 'g2@g.us', name: 'Grup 2', memberCount: 1 }],
    tag: 'ai'
  });
  plan.planMessageId = opts.planMsgId || 'plan_msg_1';
  return plan;
}

function newDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-')), 't.db');
  return { db: getDb(p), dbPath: p };
}

test('handleYes without reply tells user to reply to plan', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const msg = fakeMsg('!yes', { quotedId: null });
  await handleYes({ msg, planStore, db, config: { media_dir: 'data/media', delay_min_sec: 0, delay_max_sec: 0 } });
  assert.ok(msg.replies[0].includes('Reply pesan rencana'));
});

test('handleYes with no matching plan says none waiting', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const msg = fakeMsg('!yes', { quotedId: 'unknown_plan' });
  await handleYes({ msg, planStore, db, config: { media_dir: 'data/media', delay_min_sec: 0, delay_max_sec: 0 } });
  assert.ok(msg.replies[0].includes('Tidak ada broadcast menunggu'));
});

test('handleYes confirms and runs broadcast, sends progress + summary', async () => {
  const planStore = new PlanStore();
  const { db, dbPath } = newDb();
  setupPlan(planStore, { planMsgId: 'plan_msg_1' });
  const sendCalls = [];
  const fakeClient = { async sendMessage(to, content) { sendCalls.push({ to, content }); } };
  const msg = fakeMsg('!yes', { quotedId: 'plan_msg_1' });
  await handleYes({
    client: fakeClient, msg, planStore, db,
    config: { media_dir: path.join(os.tmpdir(), 'med'), delay_min_sec: 0, delay_max_sec: 0 },
    sendFn: async (b, item) => { sendCalls.push(item.group_id); }
  });
  assert.strictEqual(planStore._plans.size, 0);
  assert.strictEqual(sendCalls.length, 2);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 2);
  const summary = msg.replies[msg.replies.length - 1];
  assert.ok(summary.includes('Selesai'));
  db.close();
  resetDb();
});

test('handleYes aborts when media download fails', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  const plan = planStore.create({
    owner: 'me@c.us',
    contentMessage: { id: { _serialized: 'c1' }, type: 'image', caption: 'cap', async downloadMedia() { throw new Error('dl fail'); } },
    groups: [{ id: 'g1@g.us', name: 'G1', memberCount: 1 }],
    tag: 'ai'
  });
  plan.planMessageId = 'pm1';
  const msg = fakeMsg('!yes', { quotedId: 'pm1' });
  await handleYes({
    msg, planStore, db,
    config: { media_dir: path.join(os.tmpdir(), 'med'), delay_min_sec: 0, delay_max_sec: 0 }
  });
  assert.ok(msg.replies.some(r => r.includes('Gagal mengunduh media')));
  assert.ok(msg.replies.some(r => r.includes('dibatalkan')));
  const rows = db.prepare('SELECT * FROM broadcasts').all();
  assert.strictEqual(rows.length, 0);
  db.close();
  resetDb();
});

test('handleCancel cancels a pending plan', async () => {
  const planStore = new PlanStore();
  const { db } = newDb();
  setupPlan(planStore, { planMsgId: 'pm1' });
  const msg = fakeMsg('!cancel', { quotedId: 'pm1' });
  await handleCancel({ msg, planStore });
  assert.strictEqual(planStore._plans.size, 0);
  assert.ok(msg.replies[0].includes('Dibatalkan'));
});

test('handleResume continues an interrupted broadcast', async () => {
  const { db, dbPath } = newDb();
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 2, 1, 0, ?)`).run(new Date().toISOString());
  db.prepare("INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, 'sent')").run('g1@g.us', 'G1');
  db.prepare("INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, 'pending')").run('g2@g.us', 'G2');
  const calls = [];
  const msg = fakeMsg('!resume', { quotedId: null });
  await handleResume({
    msg, db,
    config: { delay_min_sec: 0, delay_max_sec: 0 },
    sendFn: async (b, item) => { calls.push(item.group_id); }
  });
  assert.deepStrictEqual(calls, ['g2@g.us']);
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'completed');
  db.close();
  resetDb();
});

test('handleAbort aborts an interrupted broadcast', async () => {
  const { db } = newDb();
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 2, 1, 0, ?)`).run(new Date().toISOString());
  db.prepare("INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, 'sent')").run('g1@g.us', 'G1');
  db.prepare("INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, 'pending')").run('g2@g.us', 'G2');
  const msg = fakeMsg('!abort', { quotedId: null });
  await handleAbort({ msg, db });
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=?').get(1);
  assert.strictEqual(b.status, 'aborted');
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id=?').all(1);
  assert.strictEqual(items[1].status, 'skipped');
  db.close();
  resetDb();
});
