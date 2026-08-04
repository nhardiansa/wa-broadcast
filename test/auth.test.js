const test = require('node:test');
const assert = require('node:assert');
const { isOwner } = require('../src/auth');

test('isOwner true when sender number matches', () => {
  const msg = { key: { fromMe: false, remoteJid: '6281@c.us' } };
  assert.strictEqual(isOwner(msg, '6281@c.us', '6281'), true);
});

test('isOwner true when group participant matches', () => {
  const msg = { key: { fromMe: false, remoteJid: 'grp@g.us', participant: '6281@c.us' } };
  assert.strictEqual(isOwner(msg, '6281@c.us', '6281'), true);
});

test('isOwner false for non-owner number', () => {
  const msg = { key: { fromMe: false, remoteJid: '999@c.us' } };
  assert.strictEqual(isOwner(msg, '6281@c.us', '999'), false);
});

test('isOwner true when msg.key.fromMe is true (self-chat)', () => {
  const msg = { key: { fromMe: true, remoteJid: '100000000000001@lid' } };
  assert.strictEqual(isOwner(msg, '6280000000001@c.us', null), true);
});

test('isOwner false when sender is lid and not fromMe', () => {
  const msg = { key: { fromMe: false, remoteJid: '100000000000001@lid' } };
  assert.strictEqual(isOwner(msg, '6280000000001@c.us', null), false);
});
