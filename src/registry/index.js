const { ExcelRegistry } = require('./excel');
const { SheetsRegistry } = require('./sheets');
const { ExcelContactsRegistry } = require('./contacts-excel');
const { SheetsContactsRegistry } = require('./contacts-sheets');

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

function createContactsRegistry(config) {
  const sheetName = config.contacts_sheet_name || 'Personal Broadcast Contacts';
  switch (config.registry_backend) {
    case 'excel':
      return new ExcelContactsRegistry(config.groups_file, { sheetName });
    case 'sheets':
      return new SheetsContactsRegistry({
        webappUrl: config.sheets_webapp_url,
        secret: config.sheets_secret,
        sheetName
      });
    default:
      throw new Error(`Unknown registry_backend: ${config.registry_backend}`);
  }
}

module.exports = { createRegistry, createContactsRegistry, backendLabel };
