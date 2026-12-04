const SQL = `
CREATE TABLE IF NOT EXISTS broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL,
  status TEXT NOT NULL,
  content_type TEXT NOT NULL,
  content_text TEXT,
  media_cache_path TEXT,
  media_mimetype TEXT,
  media_filename TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  replied_message_id TEXT,
  created_at TEXT,
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS broadcast_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  broadcast_id INTEGER NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TEXT,
  error TEXT,
  FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id)
);
CREATE TABLE IF NOT EXISTS media_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mimetype TEXT,
  filename TEXT,
  created_at TEXT
);
`;

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(db) {
  db.exec(SQL);
  ensureColumn(db, 'broadcasts', 'target_type', "TEXT NOT NULL DEFAULT 'group'");
}

module.exports = { initSchema, ensureColumn };
