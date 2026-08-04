const test = require('node:test');
const assert = require('node:assert');
const { handleSync } = require('../src/commands/sync');

function fakeClient(groups) {
  return {
    async getChats() {
      return groups.map(g => ({
        isGroup: g.isGroup !== false,
        id: { _serialized: g.id },
        name: g.name,
        participantCount: g.count
      }));
    }
  };
}

function fakeMsg() {
  const replies = [];
  return { replies, async reply(text) { replies.push(text); return { id: { _serialized: 'r' + replies.length } }; } };
}

test('handleSync replies with summary on success', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5 }, { id: 'g2@g.us', name: 'B', count: 7 }]);
  let synced;
  const registry = { async syncGroups(g) { synced = g; return { added: 2, updated: 0, inactive: 0 }; } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.strictEqual(synced.length, 2);
  assert.strictEqual(synced[0].id, 'g1@g.us');
  assert.ok(msg.replies[0].includes('2 grup baru'));
});

test('handleSync filters out non-group chats', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5, isGroup: false }]);
  const registry = { async syncGroups(g) { return { added: g.length, updated: 0, inactive: 0 }; } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.ok(msg.replies[0].includes('0 grup baru'));
});

test('handleSync replies error after 3 failed write attempts', async () => {
  const client = fakeClient([{ id: 'g1@g.us', name: 'A', count: 5 }]);
  const registry = { async syncGroups() { throw new Error('locked'); } };
  const msg = fakeMsg();
  await handleSync({ client, registry, msg });
  assert.ok(msg.replies[0].toLowerCase().includes('gagal'));
  assert.ok(msg.replies[0].toLowerCase().includes('locked'));
});
