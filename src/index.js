const path = require('path');
const { loadConfig } = require('./config');
const { createClient } = require('./client');
const { createRegistry } = require('./registry');
const { getDb } = require('./db');
const { isOwner } = require('./auth');
const { parseCommand } = require('./commands/parser');
const { PlanStore } = require('./commands/plans');
const { handleSync } = require('./commands/sync');
const { handleBroadcast } = require('./commands/broadcast');
const { handleYes, handleCancel, handleResume, handleAbort } = require('./commands/confirm');
const { handleHelp, handleGroupTags } = require('./commands/help');
const { notifyInterrupted } = require('./broadcast/resume');

async function main() {
  const configPath = path.join(__dirname, '..', 'config.json');
  const config = loadConfig(configPath);

  const { client, ready } = createClient();
  const registry = createRegistry(config);
  const db = getDb(path.join(__dirname, '..', config.db_path));
  const planStore = new PlanStore();

  client.on('message', async (msg) => {
    try {
      const owner = await isOwner(msg, config.owner_number);
      console.log(`[DEBUG] from=${msg.from} author=${msg.author} fromMe=${msg.fromMe} body="${msg.body}" isOwner=${owner}`);
      if (!owner) return;
      const parsed = parseCommand(msg.body);
      if (!parsed) return;

      const ctx = { client, registry, db, config, msg, planStore };

      switch (parsed.command) {
        case '!sync':
          await handleSync(ctx);
          break;
        case '!broadcast':
          await handleBroadcast(ctx);
          break;
        case '!yes':
          await handleYes(ctx);
          break;
        case '!cancel':
          await handleCancel(ctx);
          break;
        case '!resume':
          await handleResume(ctx);
          break;
        case '!abort':
          await handleAbort(ctx);
          break;
        case '!grouptags':
          await handleGroupTags(ctx);
          break;
        case '!help':
          await handleHelp(ctx);
          break;
      }
    } catch (err) {
      console.error('Handler error:', err);
    }
  });

  await client.initialize();
  await ready;

  await notifyInterrupted({ client, db, owner: config.owner_number });
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
