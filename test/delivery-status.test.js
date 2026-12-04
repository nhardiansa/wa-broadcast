const test = require('node:test');
const assert = require('node:assert');
const { writeDeliveryStatus, createDeliveryTracker } = require('../src/registry/delivery-status');

test('writeDeliveryStatus writes check mark for success', async () => {
  const calls = [];
  const registry = { async writeDelivery(u) { calls.push(u); return { updated: 1, missing: [] }; } };
  const res = await writeDeliveryStatus({ registry, targetType: 'contact', number: '6281234567890', ok: true });
  assert.deepStrictEqual(res, { ok: true, missing: [] });
  assert.deepStrictEqual(calls[0], [{ number: '6281234567890', status: '✅' }]);
});

test('writeDeliveryStatus writes cross for failure', async () => {
  const calls = [];
  const registry = { async writeDelivery(u) { calls.push(u); return { updated: 1, missing: [] }; } };
  await writeDeliveryStatus({ registry, targetType: 'contact', number: '6281234567890', ok: false });
  assert.strictEqual(calls[0][0].status, '❌');
});

test('writeDeliveryStatus never throws on registry failure', async () => {
  const registry = { async writeDelivery() { throw new Error('file terkunci'); } };
  const res = await writeDeliveryStatus({ registry, targetType: 'contact', number: '6281234567890', ok: true });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.error, 'file terkunci');
});

test('writeDeliveryStatus skips group broadcasts', async () => {
  let called = false;
  const registry = { async writeDelivery() { called = true; } };
  const res = await writeDeliveryStatus({ registry, targetType: 'group', number: '6281234567890', ok: true });
  assert.strictEqual(res.skipped, true);
  assert.strictEqual(called, false);
});

test('createDeliveryTracker collects failures and missing numbers', async () => {
  let n = 0;
  const registry = {
    async writeDelivery() {
      n++;
      if (n === 1) throw new Error('file terkunci');
      return { updated: 1, missing: ['628123456791'] };
    }
  };
  const tracker = createDeliveryTracker({ registry, targetType: 'contact' });
  await tracker.write('6281234567890', true);
  await tracker.write('628123456791', false);

  assert.strictEqual(tracker.failures.length, 1);
  assert.strictEqual(tracker.failures[0].error, 'file terkunci');
  assert.deepStrictEqual([...tracker.missing], ['628123456791']);
});
