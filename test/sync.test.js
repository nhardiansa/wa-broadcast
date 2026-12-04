const test = require('node:test');
const assert = require('node:assert');
const { handleSync } = require('../src/commands/sync');

function fakeSock(groupsMap) {
  return { async groupFetchAllParticipating() { return groupsMap; } };
}

function fakeCtx(overrides = {}) {
  const replies = [];
  const reply = async (text) => { replies.push(text); };
  return { sock: fakeSock(overrides.groups || {}), registry: overrides.registry, msg: {}, reply, replies, config: overrides.config || { registry_backend: 'excel' } };
}

test('handleSync replies with summary on success', async () => {
  const registry = { async syncGroups(g) { return { added: 2, updated: 0, inactive: 0 }; } };
  const groups = {
    'g1@g.us': { subject: 'A', participants: [{}, {}, {}] },
    'g2@g.us': { subject: 'B', participants: [{}] }
  };
  const ctx = fakeCtx({ groups, registry });
  await handleSync(ctx);
  assert.ok(ctx.replies[0].includes('2 grup baru'));
  assert.ok(ctx.replies[0].includes('Total 2 grup'));
});

test('handleSync maps metadata correctly', async () => {
  let synced;
  const registry = { async syncGroups(g) { synced = g; return { added: 0, updated: 0, inactive: 0 }; } };
  const groups = {
    'g1@g.us': { subject: 'Grup Satu', participants: [{}, {}] }
  };
  const ctx = fakeCtx({ groups, registry });
  await handleSync(ctx);
  assert.strictEqual(synced.length, 1);
  assert.strictEqual(synced[0].id, 'g1@g.us');
  assert.strictEqual(synced[0].name, 'Grup Satu');
  assert.strictEqual(synced[0].memberCount, 2);
});

test('handleSync replies error when group fetch fails 3 times', async () => {
  const err = new Error('groupFetch failed');
  const sock = { async groupFetchAllParticipating() { throw err; } };
  const ctx = { sock, registry: {}, msg: {}, reply: (t) => ctx.replies.push(t), replies: [] };
  await handleSync({ sock: ctx.sock, registry: ctx.registry, msg: {}, reply: ctx.reply });
  assert.ok(ctx.replies[0].includes('Gagal mengambil'));
});

const fs = require('fs');
const path = require('path');
const os = require('os');
const { PlanStore } = require('../src/commands/plans');
const { syncContacts } = require('../src/commands/sync');
const snapshot = require('../src/registry/contacts-snapshot');

function tmpCache() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), 'contacts-cache.json');
}

function contactsRegistry(rows, { missingSheet = false } = {}) {
  return { async readContacts() { return { rows, missingSheet }; } };
}

function fullCtx({ groups = {}, registry, contacts, planStore, cacheFile, groupsError = false } = {}) {
  const replies = [];
  const reply = async (text) => { replies.push(text); };
  const sock = {
    async groupFetchAllParticipating() {
      if (groupsError) throw new Error('roster down');
      return groups;
    }
  };
  return {
    sock,
    registry,
    contactsRegistry: contacts,
    planStore: planStore || new PlanStore(),
    msg: {},
    reply,
    replies,
    sleepFn: async () => {},
    config: {
      registry_backend: 'excel',
      contacts_cache_file: cacheFile || tmpCache(),
      contacts_sheet_name: 'Personal Broadcast Contacts'
    }
  };
}

const GROUP_OK = { async syncGroups() { return { added: 2, updated: 3, inactive: 1 }; } };
const GROUP_FAIL = { async syncGroups() { throw new Error('file terkunci'); } };

test('syncContacts normalizes, dedupes and counts stats', async () => {
  const cacheFile = tmpCache();
  const rows = [
    { raw_number: '081234567890', name: 'Budi', row: 2 },
    { raw_number: '6281234567890', name: 'Budi Lain', row: 3 },
    { raw_number: '81234567890', name: '', row: 4 },
    { raw_number: '12ab', name: 'Rusak', row: 5 },
    { raw_number: '628123456791', name: 'Sari', row: 6 }
  ];
  const res = await syncContacts({ contactsRegistry: contactsRegistry(rows), cacheFile, sheetName: 'Personal Broadcast Contacts' });

  assert.deepStrictEqual(res.stats, { total: 5, valid: 2, duplicates: 2, invalid: 1 });
  assert.strictEqual(res.rows.length, 2);
  assert.strictEqual(res.rows[0].number, '6281234567890');
  assert.strictEqual(res.rows[0].name, 'Budi');
  assert.strictEqual(res.rows[0].jid, '6281234567890@s.whatsapp.net');
  assert.strictEqual(res.rows[1].number, '628123456791');
  assert.strictEqual(res.invalid[0].row, 5);
});

test('syncContacts picks first non-empty name for duplicates', async () => {
  const cacheFile = tmpCache();
  const rows = [
    { raw_number: '081234567890', name: '', row: 2 },
    { raw_number: '6281234567890', name: 'Nama Kedua', row: 3 }
  ];
  const res = await syncContacts({ contactsRegistry: contactsRegistry(rows), cacheFile, sheetName: 'S' });
  assert.strictEqual(res.rows[0].name, 'Nama Kedua');
  assert.strictEqual(res.stats.duplicates, 1);
});

test('syncContacts throws when the sheet is missing', async () => {
  await assert.rejects(
    () => syncContacts({ contactsRegistry: contactsRegistry([], { missingSheet: true }), cacheFile: tmpCache(), sheetName: 'Personal Broadcast Contacts' }),
    /belum ada/
  );
});

test('group success + personal failure reports both stages', async () => {
  const cacheFile = tmpCache();
  const ctx = fullCtx({
    groups: { 'g1@g.us': { subject: 'A', participants: [{}] } },
    registry: GROUP_OK,
    contacts: { async readContacts() { throw new Error('sheet offline'); } },
    cacheFile
  });
  await handleSync(ctx);
  const text = ctx.replies[0];
  assert.ok(text.includes('Sync grup selesai'));
  assert.ok(text.includes('Sync personal gagal: sheet offline'));
  assert.ok(text.includes('!bcp dinonaktifkan'));
});

test('group failure + personal success still syncs personal', async () => {
  const cacheFile = tmpCache();
  const ctx = fullCtx({
    registry: GROUP_FAIL,
    contacts: contactsRegistry([{ raw_number: '081234567890', name: 'Budi', row: 2 }]),
    cacheFile,
    groupsError: true
  });
  await handleSync(ctx);
  const text = ctx.replies[0];
  assert.ok(text.includes('Gagal mengambil daftar grup'));
  assert.ok(text.includes('Personal: 1 dimuat'));
  assert.strictEqual(snapshot.read(cacheFile).rows.length, 1);
});

test('both stages failing reports both errors', async () => {
  const cacheFile = tmpCache();
  const ctx = fullCtx({
    registry: GROUP_FAIL,
    contacts: { async readContacts() { throw new Error('tab hilang'); } },
    cacheFile,
    groupsError: true
  });
  await handleSync(ctx);
  const text = ctx.replies[0];
  assert.ok(text.includes('Gagal mengambil daftar grup'));
  assert.ok(text.includes('Sync personal gagal: tab hilang'));
});

test('personal failure marks previous snapshot stale and keeps its rows', async () => {
  const cacheFile = tmpCache();
  snapshot.write(cacheFile, { rows: [{ number: '6281234567890', jid: '6281234567890@s.whatsapp.net', name: 'Budi' }] });
  const before = snapshot.read(cacheFile);

  const ctx = fullCtx({
    groups: {},
    registry: GROUP_OK,
    contacts: { async readContacts() { throw new Error('timeout'); } },
    cacheFile
  });
  await handleSync(ctx);

  const after = snapshot.read(cacheFile);
  assert.strictEqual(after.stale, true);
  assert.deepStrictEqual(after.rows, before.rows);
  assert.strictEqual(after.revision, before.revision);
});

test('revision change cancels pending contact plans', async () => {
  const cacheFile = tmpCache();
  const planStore = new PlanStore();
  const plan = planStore.create({
    owner: 'me', contentMessage: {}, type: 'contact',
    recipients: [], revision: 'sha1:old', chatJid: 'me'
  });
  planStore.markPending(plan.id);

  const ctx = fullCtx({
    groups: {},
    registry: GROUP_OK,
    contacts: contactsRegistry([{ raw_number: '081234567890', name: 'Budi', row: 2 }]),
    planStore,
    cacheFile
  });
  await handleSync(ctx);

  assert.strictEqual(planStore.get(plan.id).status, 'cancelled');
  assert.strictEqual(planStore.get(plan.id).cancelReason, 'Daftar personal berubah setelah sync.');
});

test('unchanged revision leaves pending contact plans alone', async () => {
  const cacheFile = tmpCache();
  snapshot.write(cacheFile, { rows: [{ number: '6281234567890', jid: '6281234567890@s.whatsapp.net', name: 'Budi' }] });
  const rev = snapshot.read(cacheFile).revision;

  const planStore = new PlanStore();
  const plan = planStore.create({
    owner: 'me', contentMessage: {}, type: 'contact',
    recipients: [], revision: rev, chatJid: 'me'
  });
  planStore.markPending(plan.id);

  const ctx = fullCtx({
    groups: {},
    registry: GROUP_OK,
    contacts: contactsRegistry([{ raw_number: '081234567890', name: 'Nama Baru', row: 2 }]),
    planStore,
    cacheFile
  });
  await handleSync(ctx);

  assert.strictEqual(planStore.get(plan.id).status, 'pending');
  assert.strictEqual(snapshot.read(cacheFile).rows[0].name, 'Nama Baru');
});

test('combined report lists duplicates and invalid numbers', async () => {
  const cacheFile = tmpCache();
  const ctx = fullCtx({
    groups: {},
    registry: GROUP_OK,
    contacts: contactsRegistry([
      { raw_number: '081234567890', name: 'Budi', row: 2 },
      { raw_number: '6281234567890', name: 'Dup', row: 3 },
      { raw_number: 'abc', name: '', row: 4 }
    ]),
    cacheFile
  });
  await handleSync(ctx);
  const text = ctx.replies[0];
  assert.ok(text.includes('Personal: 1 dimuat, 1 duplikat, 1 nomor tidak valid'));
  assert.ok(text.includes('Nomor tidak valid'));
  assert.ok(text.includes('baris 4'));
});
