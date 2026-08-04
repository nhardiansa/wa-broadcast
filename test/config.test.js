const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadConfig } = require('../src/config');

function writeCfg(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const p = path.join(dir, 'config.json');
  fs.writeFileSync(p, JSON.stringify(obj));
  return p;
}

test('loadConfig returns parsed config with all fields', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel',
    groups_file: 'data/groups.xlsx', delay_min_sec: 30, delay_max_sec: 90,
    db_path: 'data/broadcast.db', media_dir: 'data/media'
  });
  const cfg = loadConfig(p);
  assert.strictEqual(cfg.owner_number, '6281@c.us');
  assert.strictEqual(cfg.registry_backend, 'excel');
});

test('loadConfig throws on missing required field', () => {
  const p = writeCfg({ owner_number: '6281@c.us' });
  assert.throws(() => loadConfig(p), /missing required field/);
});

test('loadConfig throws on invalid registry_backend', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'csv',
    delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /registry_backend/);
});

test('loadConfig throws when delay_max < delay_min', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel', groups_file: 'g.xlsx',
    delay_min_sec: 90, delay_max_sec: 30, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /delay/);
});

test('loadConfig throws when excel backend missing groups_file', () => {
  const p = writeCfg({
    owner_number: '6281@c.us', registry_backend: 'excel',
    delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
  });
  assert.throws(() => loadConfig(p), /groups_file/);
});
