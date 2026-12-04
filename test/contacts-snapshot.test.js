const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const snapshot = require('../src/registry/contacts-snapshot');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'snap-')), 'contacts-cache.json');
}

const ROWS = [
  { number: '628111111111', jid: '628111111111@s.whatsapp.net', name: 'Budi' },
  { number: '628222222222', jid: '628222222222@s.whatsapp.net', name: 'Sari' }
];

test('read returns null when file absent', () => {
  assert.strictEqual(snapshot.read(tmpFile()), null);
});

test('read returns null when file corrupt', () => {
  const p = tmpFile();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, '{ not json');
  assert.strictEqual(snapshot.read(p), null);
});

test('read returns null when rows missing', () => {
  const p = tmpFile();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({ revision: 'sha1:x' }));
  assert.strictEqual(snapshot.read(p), null);
});

test('write then read round-trips full format', () => {
  const p = tmpFile();
  const invalid = [{ row: 7, value: '12ab', reason: 'Format nomor tidak valid' }];
  const stats = { total: 3, valid: 2, duplicates: 0, invalid: 1 };
  snapshot.write(p, { rows: ROWS, invalid, stats });
  const got = snapshot.read(p);
  assert.deepStrictEqual(got.rows, ROWS);
  assert.deepStrictEqual(got.invalid, invalid);
  assert.deepStrictEqual(got.stats, stats);
  assert.strictEqual(got.stale, false);
  assert.ok(typeof got.synced_at === 'string');
  assert.match(got.revision, /^sha1:[0-9a-f]{40}$/);
});

test('revision changes when a number changes', () => {
  const a = snapshot.revisionOf(ROWS);
  const b = snapshot.revisionOf([ROWS[0], { ...ROWS[1], number: '628222222223' }]);
  assert.notStrictEqual(a, b);
});

test('revision stable when only names change', () => {
  const a = snapshot.revisionOf(ROWS);
  const b = snapshot.revisionOf(ROWS.map(r => ({ ...r, name: r.name + ' X' })));
  assert.strictEqual(a, b);
});

test('revision ignores row order', () => {
  assert.strictEqual(snapshot.revisionOf(ROWS), snapshot.revisionOf([ROWS[1], ROWS[0]]));
});

test('stale flag is persisted', () => {
  const p = tmpFile();
  snapshot.write(p, { rows: ROWS, stale: true });
  assert.strictEqual(snapshot.read(p).stale, true);
});

test('write creates parent directory', () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'snap-')), 'nested', 'deep', 'c.json');
  snapshot.write(p, { rows: [] });
  assert.ok(fs.existsSync(p));
  assert.strictEqual(snapshot.read(p).stats.valid, 0);
});

test('write defaults stats when omitted', () => {
  const p = tmpFile();
  snapshot.write(p, { rows: [] });
  assert.deepStrictEqual(snapshot.read(p).stats, { total: 0, valid: 0, duplicates: 0, invalid: 0 });
});
