const fs = require('fs');
const path = require('path');

function loadLidMap(authDir) {
  const map = {};
  if (!fs.existsSync(authDir)) return map;
  const files = fs.readdirSync(authDir) || [];
  for (const f of files) {
    if (!f.startsWith('lid-mapping-') || !f.endsWith('.json')) continue;
    if (f.endsWith('_reverse.json')) continue;
    const pn = f.replace('lid-mapping-', '').replace('.json', '');
    try {
      const lid = JSON.parse(fs.readFileSync(path.join(authDir, f), 'utf8'));
      if (typeof lid === 'string' && lid) map[lid] = pn;
    } catch (e) {
      // file kosong/sementara yang ditulis Baileys — abaikan senyap
    }
  }
  return map;
}

module.exports = { loadLidMap };
