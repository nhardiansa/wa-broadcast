const test = require('node:test');
const assert = require('node:assert');
const { handleBroadcast } = require('../src/commands/broadcast');
const { PlanStore } = require('../src/commands/plans');

function makeReplyMsg(body, opts = {}) {
  const quoted = opts.quoted;
  return {
    key: { remoteJid: 'me@c.us' },
    message: {
      extendedTextMessage: {
        text: body,
        contextInfo: quoted
          ? { quotedMessage: quoted.message, stanzaId: quoted.id }
          : {}
      }
    }
  };
}

function ctxFor(msg, registry, planStore, config) {
  let seq = 0;
  const replies = [];
  const reply = async (t) => { replies.push(t); return { key: { id: 'reply_' + (++seq) } }; };
  return { sock: {}, registry, msg, planStore, reply, replies, config: config || { registry_backend: 'excel' } };
}

test('handleBroadcast requires reply context', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = makeReplyMsg('!broadcast !ai', { quoted: null });
  const ctx = ctxFor(msg, registry, planStore);
  await handleBroadcast(ctx);
  assert.ok(ctx.replies[0].includes('Reply pesan konten'));
});

test('handleBroadcast reports when no groups match tag', async () => {
  const registry = { async getGroupsByTag() { return []; } };
  const planStore = new PlanStore();
  const msg = makeReplyMsg('!broadcast !ai', {
    quoted: { id: 'q1', message: { conversation: 'konten' } }
  });
  const ctx = ctxFor(msg, registry, planStore);
  await handleBroadcast(ctx);
  assert.ok(ctx.replies[0].includes('Tidak ada grup aktif'));
});

test('handleBroadcast creates plan and replies numbered list', async () => {
  const groups = [
    { id: 'g1@g.us', name: 'Grup 1', memberCount: 5 },
    { id: 'g2@g.us', name: 'Grup 2', memberCount: 7 }
  ];
  const registry = { async getGroupsByTag() { return groups; } };
  const planStore = new PlanStore();
  const msg = makeReplyMsg('!broadcast !ai', {
    quoted: { id: 'q1', message: { conversation: 'konten' } }
  });
  const ctx = ctxFor(msg, registry, planStore, { delay_min_sec: 10, delay_max_sec: 30 });
  await handleBroadcast(ctx);
  assert.strictEqual(planStore._plans.size, 1);
  const plan = [...planStore._plans.values()][0];
  assert.strictEqual(plan.tag, 'ai');
  assert.strictEqual(plan.groups.length, 2);
  assert.ok(ctx.replies[0].includes('1. Grup 1'));
  assert.ok(ctx.replies[0].includes('2. Grup 2'));
  assert.ok(ctx.replies[0].includes('Delay antar grup: 10-30 dtk acak'));
  assert.ok(ctx.replies[0].includes('Estimasi selesai'));
  assert.ok(ctx.replies[0].includes('pukul'));
  assert.strictEqual(plan.planMessageId, 'reply_1');
});

test('handleBroadcast rejects bad tag format', async () => {
  const registry = { async getGroupsByTag() { return [{ id: 'g', name: 'G', memberCount: 1 }]; } };
  const planStore = new PlanStore();
  const msg = makeReplyMsg('!broadcast ai', {
    quoted: { id: 'q1', message: { conversation: 'konten' } }
  });
  const ctx = ctxFor(msg, registry, planStore);
  await handleBroadcast(ctx);
  assert.ok(ctx.replies[0].includes('Format'));
  assert.strictEqual(planStore._plans.size, 0);
});
