const { ExcelRegistry } = require('./excel');

function createRegistry(config) {
  switch (config.registry_backend) {
    case 'excel':
      return new ExcelRegistry(config.groups_file);
    case 'sheets':
      throw new Error('Sheets backend not yet implemented');
    default:
      throw new Error(`Unknown registry_backend: ${config.registry_backend}`);
  }
}

module.exports = { createRegistry };
