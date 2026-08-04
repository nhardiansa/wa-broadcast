const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { initSchema } = require('./schema');

let _db = null;
let _currentPath = null;

function getDb(dbPath) {
  if (_db && _currentPath === dbPath) return _db;
  if (_db) _db.close();
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  _db = new Database(dbPath);
  _db.pragma('journal_mode = WAL');
  initSchema(_db);
  _currentPath = dbPath;
  return _db;
}

function resetDb() {
  if (_db) { _db.close(); _db = null; _currentPath = null; }
}

module.exports = { getDb, resetDb };
