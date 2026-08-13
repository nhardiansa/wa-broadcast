const fs = require('fs');

const REQUIRED = ['owner_number', 'registry_backend', 'delay_min_sec', 'delay_max_sec', 'db_path', 'media_dir'];
const BACKENDS = ['excel', 'sheets'];

function loadConfig(configPath) {
  const raw = fs.readFileSync(configPath, 'utf8');
  const cfg = JSON.parse(raw);
  for (const k of REQUIRED) {
    if (cfg[k] === undefined) throw new Error(`config.json missing required field: ${k}`);
  }
  if (!BACKENDS.includes(cfg.registry_backend)) {
    throw new Error('config.registry_backend must be "excel" or "sheets"');
  }
  if (cfg.delay_min_sec < 0 || cfg.delay_max_sec < cfg.delay_min_sec) {
    throw new Error('config delay_min_sec/max invalid');
  }
  if (cfg.registry_backend === 'excel' && !cfg.groups_file) {
    throw new Error('config.groups_file required for excel backend');
  }
  if (cfg.registry_backend === 'sheets') {
    if (!cfg.sheets_webapp_url) throw new Error('config.sheets_webapp_url required for sheets backend');
    if (!cfg.sheets_secret) throw new Error('config.sheets_secret required for sheets backend');
    if (typeof cfg.sheets_secret !== 'string' || cfg.sheets_secret.length < 16) {
      throw new Error('config.sheets_secret must be at least 16 chars');
    }
    if (!cfg.groups_cache_file) throw new Error('config.groups_cache_file required for sheets backend');
  }
  return cfg;
}

module.exports = { loadConfig };
