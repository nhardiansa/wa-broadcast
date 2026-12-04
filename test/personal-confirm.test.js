const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { handleYes, handleResume, handleAbort } = require('../src/commands/confirm');
const { PlanStore } = require('../src/commands/plans');
const snapshot = require('../src/registry/contacts-snapshot');
const { getDb, resetDb } = require('../src/db');

const OWNER = '628111@c.us';
const OWNER_JID = '628111@s.whatsapp.net';
const BOT_JID = '628555@s.whatsapp.net';

const RECIPIENTS = [
  { number: '6281234567890', jid: '6281234567890@s.whatsapp.net', name: 'Budi' },
  { number: '628123456791', jid: '628123456791@s.whatsapp.net', name: '' }
];

function tmpCache() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pcf-')), 'contacts-cache.json');
}

function newDb() {
  resetDb();
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pcdb-')), 't.db');
  return getDb(p);
}

function makeYes(quotedId, jid = OWNER_JID) {
  return {
    key: { remoteJid: jid },
    message: {
      extendedTextMessage: {
        text: '!yes',
        contextInfo: { quotedMessage: { conversation: 'plan' }, stanzaId: quotedId }
      }
    }
  };
}

function setup({ planStatus = 'pending', revision, chatJid = OWNER_JID, rows = RECIPIENTS } = {}) {
  const db = newDb();
  const cacheFile = tmpCache();
  const snap = snapshot.write(cacheFile, { rows });
  const planStore = new PlanStore();
  const plan = planStore.create({
    owner: chatJid,
    contentMessage: { key: { id: 'content1', remoteJid: chatJid }, message: { conversation: 'halo' } },
    type: 'contact',
    recipients: rows,
    revision: revision === undefined ? snap.revision : revision,
    chatJid
  });
  planStore.setPlanMessageId(plan.id, 'plan_msg');
  if (planStatus === 'pending') planStore.markPending(plan.id);
  return { db, cacheFile, planStore, plan, snap };
}

function fakeContacts(overrides = {}) {
  const writes = [];
  const clears = [];
  return {
    writes,
    clears,
    async clearDelivery(rows) {
      clears.push(rows);
      if (overrides.clearError) throw new Error(overrides.clearError);
      return overrides.clearResult || { updated: rows.length, missing: [] };
    },
    async writeDelivery(updates) {
      writes.push(updates);
      if (overrides.writeError) throw new Error(overrides.writeError);
      return { updated: updates.length, missing: [] };
    }
  };
}

function ctxFor({ db, cacheFile, planStore, contactsRegistry, msg, config = {} }) {
  const replies = [];
  return {
    sock: { user: { id: '628555:1@s.whatsapp.net' } },
    msg: msg || makeYes('plan_msg'),
    db,
    planStore,
    contactsRegistry,
    lidMap: {},
    reply: async (t) => { replies.push(t); },
    replies,
    config: {
      owner_number: OWNER,
      contacts_cache_file: cacheFile,
      contacts_sheet_name: 'Personal Broadcast Contacts',
      media_dir: path.join(os.tmpdir(), 'pmedia'),
      delay_min_sec: 0,
      delay_max_sec: 0,
      ...config
    }
  };
}

test('personal !yes sends to every recipient and reports success', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  const sent = [];
  await handleYes({ ...ctx, sendFn: async (b, item) => { sent.push(item.group_id); } });

  assert.deepStrictEqual(sent, ['6281234567890@s.whatsapp.net', '628123456791@s.whatsapp.net']);
  assert.strictEqual(contacts.clears.length, 1);
  assert.strictEqual(contacts.clears[0].length, 2);
  assert.strictEqual(contacts.writes.length, 2);
  assert.strictEqual(contacts.writes[0][0].status, '✅');

  const b = db.prepare('SELECT * FROM broadcasts WHERE id=1').get();
  assert.strictEqual(b.target_type, 'contact');
  assert.strictEqual(b.tag, '');
  assert.strictEqual(b.status, 'completed');
  assert.strictEqual(b.sent, 2);
  assert.strictEqual(b.failed, 0);
  assert.strictEqual(ctx.replies[ctx.replies.length - 1], 'Selesai: 2 terkirim, 0 gagal.');
  assert.strictEqual(planStore._plans.size, 0);
  db.close();
  resetDb();
});

test('personal !yes records cross mark for failed sends', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  let n = 0;
  await handleYes({
    ...ctx,
    sendFn: async () => { n++; if (n === 2) throw new Error('timeout'); }
  });
  assert.strictEqual(contacts.writes[1][0].status, '❌');
  const b = db.prepare('SELECT * FROM broadcasts WHERE id=1').get();
  assert.strictEqual(b.sent, 1);
  assert.strictEqual(b.failed, 1);
  db.close();
  resetDb();
});

test('personal !yes rejects a group chat', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts, msg: makeYes('plan_msg', '123@g.us') });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('hanya bisa dari chat pribadi'));
  assert.strictEqual(contacts.clears.length, 0);
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes rejects a private chat other than the preview chat', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts, msg: makeYes('plan_msg', BOT_JID) });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('chat tempat pratinjau'));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes rejects when the contact revision changed', async () => {
  const { db, cacheFile, planStore } = setup({ revision: 'sha1:old' });
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('Daftar personal berubah'));
  assert.strictEqual(contacts.clears.length, 0);
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes rejects a stale snapshot', async () => {
  const { db, cacheFile, planStore, snap } = setup();
  snapshot.write(cacheFile, { rows: snap.rows, stale: true });
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('Daftar personal berubah'));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes does not start when clearing old status fails', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts({ clearError: 'file terkunci' });
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('Gagal mengosongkan status lama'));
  assert.ok(ctx.replies[0].includes('file terkunci'));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes does not start when a number is missing from the sheet', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts({ clearResult: { updated: 1, missing: ['628123456791'] } });
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('tidak ditemukan'));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

test('personal !yes is rejected while another broadcast is in progress', async () => {
  const { db, cacheFile, planStore } = setup();
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 1, 0, 0, ?)`).run(new Date().toISOString());
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('belum selesai'));
  assert.strictEqual(contacts.clears.length, 0);
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 1);
  db.close();
  resetDb();
});

test('group !yes is rejected while a personal broadcast is in progress', async () => {
  const db = newDb();
  db.prepare(`INSERT INTO broadcasts (tag, target_type, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('', 'contact', 'in_progress', 'text', 'hi', 1, 0, 0, ?)`).run(new Date().toISOString());
  const planStore = new PlanStore();
  const plan = planStore.create({
    owner: OWNER_JID,
    contentMessage: { key: { id: 'c1', remoteJid: OWNER_JID }, message: { conversation: 'halo' } },
    groups: [{ id: 'g1@g.us', name: 'G1', memberCount: 1 }],
    tag: 'ai'
  });
  planStore.setPlanMessageId(plan.id, 'plan_msg');
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore });
  await handleYes({ ...ctx, sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('belum selesai'));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 1);
  db.close();
  resetDb();
});

test('personal !yes reports write-back failures without touching SQLite status', async () => {
  const { db, cacheFile, planStore } = setup();
  const contacts = fakeContacts({ writeError: 'file terkunci' });
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, sendFn: async () => {} });

  const b = db.prepare('SELECT * FROM broadcasts WHERE id=1').get();
  assert.strictEqual(b.sent, 2);
  const items = db.prepare('SELECT status FROM broadcast_items WHERE broadcast_id=1').all();
  assert.deepStrictEqual(items.map(i => i.status), ['sent', 'sent']);
  const summary = ctx.replies[ctx.replies.length - 1];
  assert.ok(summary.includes('Status di spreadsheet tidak lengkap'));
  assert.ok(summary.includes('Status di database tetap benar'));
  db.close();
  resetDb();
});

test('personal !yes cancels when media download fails', async () => {
  const { db, cacheFile, planStore, snap } = setup();
  const plan = [...planStore._plans.values()][0];
  plan.contentMessage = { key: { id: 'c2', remoteJid: OWNER_JID }, message: { imageMessage: { mimetype: 'image/png' } } };
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile, planStore, contactsRegistry: contacts });
  await handleYes({ ...ctx, downloadMediaFn: async () => { throw new Error('dl fail'); } });
  assert.ok(ctx.replies.some(r => r.includes('Gagal mengunduh media')));
  assert.strictEqual(db.prepare('SELECT * FROM broadcasts').all().length, 0);
  db.close();
  resetDb();
});

function insertPersonal(db, { items }) {
  db.prepare(`INSERT INTO broadcasts (tag, target_type, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('', 'contact', 'in_progress', 'text', 'hi', ?, 0, 0, ?)`).run(items.length, new Date().toISOString());
  const stmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (1, ?, ?, ?)');
  for (const it of items) stmt.run(it.jid, it.name, it.status);
}

test('personal !resume sends only pending items and reports unknown results', async () => {
  const db = newDb();
  insertPersonal(db, {
    items: [
      { jid: '6281234567890@s.whatsapp.net', name: 'Budi', status: 'sent' },
      { jid: '628123456791@s.whatsapp.net', name: '628123456791', status: 'sending' },
      { jid: '628123456792@s.whatsapp.net', name: 'Sari', status: 'pending' }
    ]
  });
  db.prepare('UPDATE broadcasts SET sent=1 WHERE id=1').run();
  const contacts = fakeContacts();
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore: new PlanStore(), contactsRegistry: contacts });
  const sent = [];
  await handleResume({ ...ctx, msg: makeYes(null), sendFn: async (b, item) => { sent.push(item.group_id); } });

  assert.deepStrictEqual(sent, ['628123456792@s.whatsapp.net']);
  assert.strictEqual(contacts.writes.length, 1);
  const summary = ctx.replies[ctx.replies.length - 1];
  assert.ok(summary.includes('Hasil tidak diketahui'));
  assert.ok(summary.includes('628123456791'));
  db.close();
  resetDb();
});

test('personal !resume does not resend failed items', async () => {
  const db = newDb();
  insertPersonal(db, {
    items: [
      { jid: '6281234567890@s.whatsapp.net', name: 'Budi', status: 'failed' },
      { jid: '628123456791@s.whatsapp.net', name: 'Sari', status: 'pending' }
    ]
  });
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore: new PlanStore(), contactsRegistry: fakeContacts() });
  const sent = [];
  await handleResume({ ...ctx, msg: makeYes(null), sendFn: async (b, item) => { sent.push(item.group_id); } });
  assert.deepStrictEqual(sent, ['628123456791@s.whatsapp.net']);
  db.close();
  resetDb();
});

test('personal !resume is refused outside a private owner chat', async () => {
  const db = newDb();
  insertPersonal(db, { items: [{ jid: '6281234567890@s.whatsapp.net', name: 'Budi', status: 'pending' }] });
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore: new PlanStore(), contactsRegistry: fakeContacts() });
  await handleResume({ ...ctx, msg: makeYes(null, '123@g.us'), sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('chat pribadi'));
  db.close();
  resetDb();
});

test('personal !abort marks pending items skipped and keeps sending items untouched', async () => {
  const db = newDb();
  insertPersonal(db, {
    items: [
      { jid: '6281234567890@s.whatsapp.net', name: 'Budi', status: 'sent' },
      { jid: '628123456791@s.whatsapp.net', name: 'Sari', status: 'sending' },
      { jid: '628123456792@s.whatsapp.net', name: 'Dewi', status: 'pending' }
    ]
  });
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore: new PlanStore() });
  await handleAbort({ ...ctx, msg: makeYes(null) });

  const b = db.prepare('SELECT * FROM broadcasts WHERE id=1').get();
  assert.strictEqual(b.status, 'aborted');
  const items = db.prepare('SELECT status FROM broadcast_items WHERE broadcast_id=1 ORDER BY id').all();
  assert.deepStrictEqual(items.map(i => i.status), ['sent', 'sending', 'skipped']);
  assert.ok(ctx.replies[0].includes('personal'));
  assert.ok(ctx.replies[0].includes('tidak bisa ditarik'));
  db.close();
  resetDb();
});

test('!resume reports a conflict when several broadcasts are interrupted', async () => {
  const db = newDb();
  insertPersonal(db, { items: [{ jid: '6281234567890@s.whatsapp.net', name: 'Budi', status: 'pending' }] });
  db.prepare(`INSERT INTO broadcasts (tag, status, content_type, content_text, total, sent, failed, created_at)
    VALUES ('ai', 'in_progress', 'text', 'hi', 1, 0, 0, ?)`).run(new Date().toISOString());
  const ctx = ctxFor({ db, cacheFile: tmpCache(), planStore: new PlanStore(), contactsRegistry: fakeContacts() });
  await handleResume({ ...ctx, msg: makeYes(null), sendFn: async () => { throw new Error('should not send'); } });
  assert.ok(ctx.replies[0].includes('2 broadcast tertunda'));
  db.close();
  resetDb();
});
