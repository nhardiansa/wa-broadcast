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
