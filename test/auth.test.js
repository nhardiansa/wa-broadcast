const test = require('node:test');
const assert = require('node:assert');
const { isOwner } = require('../src/auth');

test('isOwner true when msg.from matches (DM)', async () => {
  assert.strictEqual(await isOwner({ from: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner true when msg.author matches (group context)', async () => {
  assert.strictEqual(await isOwner({ from: 'grp@g.us', author: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner false for non-owner', async () => {
  assert.strictEqual(await isOwner({ from: '999@c.us' }, '6281@c.us'), false);
});

test('isOwner true when msg.fromMe is true (self-chat with @lid)', async () => {
  assert.strictEqual(await isOwner({ from: '100000000000001@lid', fromMe: true }, '6280000000001@c.us'), true);
});

test('isOwner false when fromMe is false and number does not match', async () => {
  assert.strictEqual(await isOwner({ from: '100000000000001@lid', fromMe: false }, '6280000000001@c.us'), false);
});

test('isOwner true when @lid resolves to owner via getContact', async () => {
  const msg = {
    from: '100000000000001@lid',
    fromMe: false,
    async getContact() { return { id: { _serialized: '6280000000001@c.us' }, number: '6280000000001' }; }
  };
  assert.strictEqual(await isOwner(msg, '6280000000001@c.us'), true);
});

test('isOwner false when @lid resolves to a different number', async () => {
  const msg = {
    from: '12345@lid',
    fromMe: false,
    async getContact() { return { id: { _serialized: '999999@c.us' }, number: '999999' }; }
  };
  assert.strictEqual(await isOwner(msg, '6280000000001@c.us'), false);
});

test('isOwner false when getContact throws', async () => {
  const msg = {
    from: '12345@lid',
    fromMe: false,
    async getContact() { throw new Error('boom'); }
  };
  assert.strictEqual(await isOwner(msg, '6280000000001@c.us'), false);
});
