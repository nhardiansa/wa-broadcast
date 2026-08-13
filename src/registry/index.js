const { ExcelRegistry } = require('./excel');
const { SheetsRegistry } = require('./sheets');

function createRegistry(config) {
  switch (config.registry_backend) {
    case 'excel':
      return new ExcelRegistry(config.groups_file);
    case 'sheets':
      return new SheetsRegistry({
        webappUrl: config.sheets_webapp_url,
        secret: config.sheets_secret,
        cacheFile: config.groups_cache_file,
        backupFile: config.groups_file || null
      });
    default:
      throw new Error(`Unknown registry_backend: ${config.registry_backend}`);
  }
}

function backendLabel(config) {
  return config.registry_backend === 'sheets' ? 'Google Sheets' : 'Excel';
}

module.exports = { createRegistry, backendLabel };
