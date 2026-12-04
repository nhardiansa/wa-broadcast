const test = require('node:test');
const assert = require('node:assert');
const { normalizeNumber, toJid } = require('../src/registry/phone');

const EXPECTED = '628123456789';

test('same number from four input styles', () => {
  assert.strictEqual(normalizeNumber('08123456789'), EXPECTED);
  assert.strictEqual(normalizeNumber('8123456789'), EXPECTED);
  assert.strictEqual(normalizeNumber('628123456789'), EXPECTED);
  assert.strictEqual(normalizeNumber('+628123456789'), EXPECTED);
});

test('leading 620 is collapsed', () => {
  assert.strictEqual(normalizeNumber('6208123456789'), EXPECTED);
});

test('separators are ignored', () => {
  assert.strictEqual(normalizeNumber('+62 812-3456-789'), EXPECTED);
  assert.strictEqual(normalizeNumber('0812.3456.789'), EXPECTED);
  assert.strictEqual(normalizeNumber('(0812) 3456 789'), EXPECTED);
  assert.strictEqual(normalizeNumber('  08123456789  '), EXPECTED);
});

test('too short is rejected', () => {
  assert.strictEqual(normalizeNumber('0812345'), null);
  assert.strictEqual(normalizeNumber('812345'), null);
});

test('too long is rejected', () => {
  assert.strictEqual(normalizeNumber('628123456789012345'), null);
});

test('letters and symbols are rejected', () => {
  assert.strictEqual(normalizeNumber('12ab'), null);
  assert.strictEqual(normalizeNumber('0812abc789'), null);
  assert.strictEqual(normalizeNumber('0812#3456789'), null);
});

test('non-+62 international prefix rejected', () => {
  assert.strictEqual(normalizeNumber('+60123456789'), null);
  assert.strictEqual(normalizeNumber('+14155552671'), null);
});

test('empty and nullish rejected', () => {
  assert.strictEqual(normalizeNumber(''), null);
  assert.strictEqual(normalizeNumber('   '), null);
  assert.strictEqual(normalizeNumber(null), null);
  assert.strictEqual(normalizeNumber(undefined), null);
});

test('local number not starting with 8/08/62 rejected', () => {
  assert.strictEqual(normalizeNumber('0211234567'), null);
  assert.strictEqual(normalizeNumber('1234567890'), null);
});

test('toJid builds s.whatsapp.net target', () => {
  assert.strictEqual(toJid(EXPECTED), '628123456789@s.whatsapp.net');
});
