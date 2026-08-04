const test = require('node:test');
const assert = require('node:assert');
const { getBody, getType, getSenderNumber, isGroup, getQuotedMsg } = require('../src/wa-utils');

test('getBody extracts conversation text', () => {
  assert.strictEqual(getBody({ message: { conversation: 'halo' } }), 'halo');
});

test('getBody extracts extendedTextMessage text', () => {
  assert.strictEqual(getBody({ message: { extendedTextMessage: { text: '!help' } } }), '!help');
});

test('getBody extracts image caption', () => {
  assert.strictEqual(getBody({ message: { imageMessage: { caption: 'poster' } } }), 'poster');
});

test('getBody returns empty for unknown', () => {
  assert.strictEqual(getBody({ message: {} }), '');
  assert.strictEqual(getBody(null), '');
});

test('getType returns text/image/document', () => {
  assert.strictEqual(getType({ message: { conversation: 'x' } }), 'text');
  assert.strictEqual(getType({ message: { imageMessage: {} } }), 'image');
  assert.strictEqual(getType({ message: { documentMessage: {} } }), 'document');
});

test('getSenderNumber extracts from remoteJid', () => {
  assert.strictEqual(getSenderNumber({ key: { remoteJid: '6281@c.us' } }), '6281');
});

test('getSenderNumber uses participant in group', () => {
  assert.strictEqual(getSenderNumber({ key: { remoteJid: 'grp@g.us', participant: '6281@c.us' } }), '6281');
});

test('getSenderNumber resolves lid via lidMap', () => {
  const lidMap = { '100000000000001': '6280000000001' };
  assert.strictEqual(getSenderNumber({ key: { remoteJid: '100000000000001@lid' } }, lidMap), '6280000000001');
});

test('getSenderNumber returns null for unresolvable lid', () => {
  assert.strictEqual(getSenderNumber({ key: { remoteJid: 'x@lid' } }, {}), null);
});

test('isGroup true for group jid', () => {
  assert.strictEqual(isGroup({ key: { remoteJid: 'grp@g.us' } }), true);
  assert.strictEqual(isGroup({ key: { remoteJid: 'me@c.us' } }), false);
});

test('getQuotedMsg returns embedded quoted message', () => {
  const msg = {
    key: { remoteJid: 'me@c.us' },
    message: {
      extendedTextMessage: {
        text: '!broadcast !ai',
        contextInfo: { stanzaId: 'abc', quotedMessage: { conversation: 'konten' } }
      }
    }
  };
  const q = getQuotedMsg(msg);
  assert.ok(q);
  assert.strictEqual(q.key.id, 'abc');
  assert.strictEqual(q.message.conversation, 'konten');
});

test('getQuotedMsg returns null when no quote', () => {
  assert.strictEqual(getQuotedMsg({ message: { conversation: 'x' } }), null);
});
