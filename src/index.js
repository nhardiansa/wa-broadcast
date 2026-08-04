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

  await waitForWhatsAppReady(client, config);
  await notifyInterrupted({ client, db, owner: config.owner_number });
}

async function waitForWhatsAppReady(client, config) {
  const owner = config.owner_number;
  await client.sendMessage(owner, 'Bot terhubung. Menunggu WhatsApp Web siap sepenuhnya...');

  const maxAttempts = 12;
  const delayMs = 5000;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await client.getChats();
      await client.sendMessage(owner, 'Bot siap! Silakan kirim perintah seperti !help atau !sync.');
      console.log('WhatsApp Web ready.');
      return;
    } catch (err) {
      console.log(`[warmup] attempt ${attempt}/${maxAttempts} failed: ${err.message}`);
      if (attempt === maxAttempts) {
        await client.sendMessage(owner, 'Bot terhubung tapi WhatsApp Web belum siap. Coba !sync dalam 30 detik.');
        return;
      }
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
