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

const SHEETS_BASE = {
  owner_number: '6281@c.us', registry_backend: 'sheets',
  sheets_webapp_url: 'https://script.google.com/macros/s/AKfy/exec', sheets_secret: 'x'.repeat(20),
  groups_cache_file: 'data/groups-cache.json',
  delay_min_sec: 30, delay_max_sec: 90, db_path: 'x.db', media_dir: 'm'
};

test('loadConfig accepts sheets backend with required fields', () => {
  const cfg = loadConfig(writeCfg({ ...SHEETS_BASE }));
  assert.strictEqual(cfg.registry_backend, 'sheets');
  assert.strictEqual(cfg.sheets_webapp_url, SHEETS_BASE.sheets_webapp_url);
});

test('loadConfig throws when sheets missing sheets_webapp_url', () => {
  const { sheets_webapp_url, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /sheets_webapp_url/);
});

test('loadConfig throws when sheets missing sheets_secret', () => {
  const { sheets_secret, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /sheets_secret/);
});

test('loadConfig throws when sheets_secret too short', () => {
  assert.throws(() => loadConfig(writeCfg({ ...SHEETS_BASE, sheets_secret: 'short' })), /sheets_secret/);
});

test('loadConfig throws when sheets missing groups_cache_file', () => {
  const { groups_cache_file, ...rest } = SHEETS_BASE;
  assert.throws(() => loadConfig(writeCfg(rest)), /groups_cache_file/);
});

test('loadConfig accepts sheets without groups_file (no backup)', () => {
  const cfg = loadConfig(writeCfg(SHEETS_BASE));
  assert.strictEqual(cfg.groups_file, undefined);
});
