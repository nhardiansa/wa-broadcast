const test = require('node:test');
const assert = require('node:assert');
const { handleHelp, handleGroupTags } = require('../src/commands/help');

function fakeMsg() {
  const replies = [];
  return { replies, async reply(text) { replies.push(text); return { id: { _serialized: 'r' } }; } };
}

test('handleHelp replies with all commands', async () => {
  const msg = fakeMsg();
  await handleHelp({ msg });
  const t = msg.replies[0];
  for (const cmd of ['!sync', '!broadcast', '!yes', '!cancel', '!resume', '!abort', '!grouptags', '!help']) {
    assert.ok(t.includes(cmd), `missing ${cmd}`);
  }
});

test('handleGroupTags replies with tag counts', async () => {
  const registry = { async getAllTags() { return { ai: 3, webinar: 1 }; } };
  const msg = fakeMsg();
  await handleGroupTags({ registry, msg });
  const t = msg.replies[0];
  assert.ok(t.includes('ai'));
  assert.ok(t.includes('3'));
  assert.ok(t.includes('webinar'));
});

test('handleGroupTags reports when no tags yet', async () => {
  const registry = { async getAllTags() { return {}; } };
  const msg = fakeMsg();
  await handleGroupTags({ registry, msg });
  assert.ok(msg.replies[0].toLowerCase().includes('belum ada') || msg.replies[0].includes('kosong'));
});
