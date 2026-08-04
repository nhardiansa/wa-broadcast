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
  return cfg;
}

module.exports = { loadConfig };
