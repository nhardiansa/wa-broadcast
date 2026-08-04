const test = require('node:test');
const assert = require('node:assert');
const { isOwner } = require('../src/auth');

test('isOwner true when msg.from matches (DM)', () => {
  assert.strictEqual(isOwner({ from: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner true when msg.author matches (group context)', () => {
  assert.strictEqual(isOwner({ from: 'grp@g.us', author: '6281@c.us' }, '6281@c.us'), true);
});

test('isOwner false for non-owner', () => {
  assert.strictEqual(isOwner({ from: '999@c.us' }, '6281@c.us'), false);
});

test('isOwner true when msg.fromMe is true (self-chat with @lid)', () => {
  assert.strictEqual(isOwner({ from: '100000000000001@lid', fromMe: true }, '6280000000001@c.us'), true);
});

test('isOwner false when fromMe is false and number does not match', () => {
  assert.strictEqual(isOwner({ from: '100000000000001@lid', fromMe: false }, '6280000000001@c.us'), false);
});
