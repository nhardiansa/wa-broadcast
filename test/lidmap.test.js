const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadLidMap } = require('../src/lidmap');

function tmpAuthDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lidmap-'));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

test('loadLidMap builds lid->pn map', () => {
  const dir = tmpAuthDir({
    'lid-mapping-6280000000001.json': JSON.stringify('100000000000001'),
    'lid-mapping-6280000000002.json': JSON.stringify('100000000000002'),
    'pre-key-1.json': JSON.stringify({})
  });
  const map = loadLidMap(dir);
  assert.strictEqual(map['100000000000001'], '6280000000001');
  assert.strictEqual(map['100000000000002'], '6280000000002');
  assert.strictEqual(Object.keys(map).length, 2);
});

test('loadLidMap skips reverse files', () => {
  const dir = tmpAuthDir({
    'lid-mapping-6280000000001.json': JSON.stringify('111'),
    'lid-mapping-111_reverse.json': JSON.stringify('6280000000001')
  });
  const map = loadLidMap(dir);
  assert.strictEqual(map['111'], '6280000000001');
  assert.strictEqual(Object.keys(map).length, 1);
});

test('loadLidMap returns empty object for missing dir', () => {
  const map = loadLidMap(path.join(os.tmpdir(), 'does-not-exist-xyz'));
  assert.deepStrictEqual(map, {});
});
