const test = require('node:test');
const assert = require('node:assert');
const { handleBroadcast } = require('../src/commands/broadcast');
const { PlanStore } = require('../src/commands/plans');

function fakeMsg(body, opts = {}) {
  const replies = [];
  const m = {
    body,
    from: 'me@c.us',
    hasQuotedMsg: !!opts.quoted,
    replies,
    async reply(text) { const r = { id: { _serialized: 'reply_' + (replies.length + 1) } }; replies.push({ text, id: r.id._serialized }); return r; },
    async getQuotedMessage() { return opts.quoted || null; }
  };
  return m;
}

test('handleBroadcast requires reply context', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: null });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Reply pesan konten'));
});

test('handleBroadcast reports when no groups match tag', async () => {
  const registry = { async getGroupsByTag() { return []; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Tidak ada grup aktif'));
});

test('handleBroadcast creates plan and replies numbered list', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g1', name: 'Grup 1', memberCount: 5 }, { id: 'g2', name: 'Grup 2', memberCount: 7 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast !ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.strictEqual(planStore._plans.size, 1);
  const plan = [...planStore._plans.values()][0];
  assert.strictEqual(plan.tag, 'ai');
  assert.strictEqual(plan.groups.length, 2);
  assert.ok(msg.replies[0].text.includes('1. Grup 1'));
  assert.ok(msg.replies[0].text.includes('2. Grup 2'));
  assert.ok(msg.replies[0].text.includes('!yes'));
  assert.strictEqual(plan.planMessageId, 'reply_1');
});

test('handleBroadcast rejects bad tag format', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = fakeMsg('!broadcast ai', { quoted: { id: { _serialized: 'q1' } } });
  await handleBroadcast({ registry, msg, planStore });
  assert.ok(msg.replies[0].text.includes('Format'));
  assert.strictEqual(planStore._plans.size, 0);
});
