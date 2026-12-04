const test = require('node:test');
const assert = require('node:assert');
const { parseCommand, parseTagArg } = require('../src/commands/parser');

test('parseCommand returns null for non-command', () => {
  assert.strictEqual(parseCommand('halo'), null);
  assert.strictEqual(parseCommand(''), null);
  assert.strictEqual(parseCommand(null), null);
});

test('parseCommand recognizes bare command', () => {
  assert.deepStrictEqual(parseCommand('!sync'), { command: '!sync', args: '' });
  assert.deepStrictEqual(parseCommand('!help'), { command: '!help', args: '' });
});

test('parseCommand recognizes command with args', () => {
  assert.deepStrictEqual(parseCommand('!broadcast !ai'), { command: '!broadcast', args: '!ai' });
});

test('parseCommand trims whitespace', () => {
  assert.deepStrictEqual(parseCommand('  !yes  '), { command: '!yes', args: '' });
});

test('parseCommand does not match prefix-only (!bro)', () => {
  assert.strictEqual(parseCommand('!broad'), null);
});

test('parseTagArg returns lowercased tag', () => {
  assert.strictEqual(parseTagArg('!AI'), 'ai');
  assert.strictEqual(parseTagArg('!ai'), 'ai');
});

test('parseTagArg returns null when no leading bang', () => {
  assert.strictEqual(parseTagArg('ai'), null);
  assert.strictEqual(parseTagArg(''), null);
  assert.strictEqual(parseTagArg(null), null);
});

test('parseCommand recognizes !migrate', () => {
  assert.deepStrictEqual(parseCommand('!migrate'), { command: '!migrate', args: '' });
});

test('parseCommand recognizes !bcp', () => {
  assert.deepStrictEqual(parseCommand('!bcp'), { command: '!bcp', args: '' });
});
