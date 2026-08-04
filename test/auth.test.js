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
