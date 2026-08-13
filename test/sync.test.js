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
