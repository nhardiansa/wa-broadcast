const test = require('node:test');
const assert = require('node:assert');
const { PlanStore } = require('../src/commands/plans');

test('create returns pending plan with unique id', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  assert.strictEqual(p.status, 'pending');
  assert.strictEqual(p.tag, 'ai');
  assert.ok(p.id);
});

test('getByPlanMessageId finds plan after setPlanMessageId', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.setPlanMessageId(p.id, 'msg123');
  assert.strictEqual(s.getByPlanMessageId('msg123'), p);
  assert.strictEqual(s.getByPlanMessageId('nope'), null);
});

test('confirm sets status to confirmed', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.confirm(p.id);
  assert.strictEqual(p.status, 'confirmed');
});

test('cancel sets status to cancelled', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.cancel(p.id);
  assert.strictEqual(p.status, 'cancelled');
});

test('remove deletes plan', () => {
  const s = new PlanStore();
  const p = s.create({ owner: 'me', contentMessage: {}, groups: [], tag: 'ai' });
  s.remove(p.id);
  assert.strictEqual(s.get(p.id), undefined);
});

function groupPlan(store, extra = {}) {
  return store.create({
    owner: 'me@c.us',
    contentMessage: { key: { id: 'c1' }, message: { conversation: 'hi' } },
    groups: [{ id: 'g1@g.us', name: 'Grup 1' }],
    tag: 'ai',
    ...extra
  });
}

function contactPlan(store, extra = {}) {
  return store.create({
    owner: 'me@c.us',
    contentMessage: { key: { id: 'c2' }, message: { conversation: 'hi' } },
    type: 'contact',
    recipients: [{ number: '628111111111', jid: '628111111111@s.whatsapp.net', name: 'Budi' }],
    revision: 'sha1:abc',
    chatJid: 'me@c.us',
    ...extra
  });
}

test('group plan keeps legacy shape', () => {
  const s = new PlanStore();
  const p = groupPlan(s);
  assert.strictEqual(p.type, 'group');
  assert.strictEqual(p.status, 'pending');
  assert.strictEqual(p.tag, 'ai');
  assert.deepStrictEqual(p.groups, [{ id: 'g1@g.us', name: 'Grup 1' }]);
  assert.strictEqual(p.revision, null);
  assert.strictEqual(p.chatJid, null);
});

test('contact plan carries type, recipients, revision, chatJid', () => {
  const s = new PlanStore();
  const p = contactPlan(s);
  assert.strictEqual(p.type, 'contact');
  assert.strictEqual(p.tag, null);
  assert.strictEqual(p.recipients.length, 1);
  assert.strictEqual(p.revision, 'sha1:abc');
  assert.strictEqual(p.chatJid, 'me@c.us');
  assert.strictEqual(p.status, 'draft');
});

test('contact plan becomes pending after preview sent', () => {
  const s = new PlanStore();
  const p = contactPlan(s);
  s.markPending(p.id);
  assert.strictEqual(s.get(p.id).status, 'pending');
});

test('markPending does not revive a cancelled plan', () => {
  const s = new PlanStore();
  const p = contactPlan(s);
  s.cancel(p.id, 'gagal kirim pratinjau');
  s.markPending(p.id);
  assert.strictEqual(s.get(p.id).status, 'cancelled');
});

test('invalidateByType only cancels pending contact plans', () => {
  const s = new PlanStore();
  const g = groupPlan(s);
  const pendingContact = contactPlan(s);
  s.markPending(pendingContact.id);
  const draftContact = contactPlan(s);
  const confirmedContact = contactPlan(s);
  s.markPending(confirmedContact.id);
  s.confirm(confirmedContact.id);

  const affected = s.invalidateByType('contact', 'Daftar personal berubah setelah sync.');

  assert.deepStrictEqual(affected.map(p => p.id), [pendingContact.id]);
  assert.strictEqual(s.get(pendingContact.id).status, 'cancelled');
  assert.strictEqual(s.get(pendingContact.id).cancelReason, 'Daftar personal berubah setelah sync.');
  assert.strictEqual(s.get(g.id).status, 'pending');
  assert.strictEqual(s.get(g.id).cancelReason, null);
  assert.strictEqual(s.get(draftContact.id).status, 'draft');
  assert.strictEqual(s.get(confirmedContact.id).status, 'confirmed');
});

test('invalidateByType with other type leaves contacts untouched', () => {
  const s = new PlanStore();
  const p = contactPlan(s);
  s.markPending(p.id);
  s.invalidateByType('group', 'x');
  assert.strictEqual(s.get(p.id).status, 'pending');
});

test('cancel without reason keeps previous reason', () => {
  const s = new PlanStore();
  const p = contactPlan(s);
  s.markPending(p.id);
  s.cancel(p.id, 'alasan lama');
  s.cancel(p.id);
  assert.strictEqual(s.get(p.id).cancelReason, 'alasan lama');
});
