const test = require('node:test');
const assert = require('node:assert');
const { handleHelp, handleGroupTags } = require('../src/commands/help');

function ctxFor(registry) {
  const replies = [];
  const reply = async (t) => { replies.push(t); };
  return { registry, reply, replies, config: { registry_backend: 'excel' } };
}

test('handleHelp replies with all commands', async () => {
  const ctx = ctxFor({});
  await handleHelp(ctx);
  const t = ctx.replies[0];
  for (const cmd of ['!sync', '!broadcast', '!yes', '!cancel', '!resume', '!abort', '!grouptags', '!help']) {
    assert.ok(t.includes(cmd), `missing ${cmd}`);
  }
});

test('handleGroupTags replies with tag counts', async () => {
  const registry = { async getAllTags() { return { ai: 3, webinar: 1 }; } };
  const ctx = ctxFor(registry);
  await handleGroupTags(ctx);
  const t = ctx.replies[0];
  assert.ok(t.includes('ai'));
  assert.ok(t.includes('3'));
  assert.ok(t.includes('webinar'));
});

test('handleGroupTags reports when no tags yet', async () => {
  const registry = { async getAllTags() { return {}; } };
  const ctx = ctxFor(registry);
  await handleGroupTags(ctx);
  assert.ok(ctx.replies[0].includes('Belum ada tag'));
});
