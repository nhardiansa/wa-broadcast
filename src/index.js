const path = require('path');
const { loadConfig } = require('./config');
const { createClient } = require('./client');
const { createRegistry } = require('./registry');
const { getDb } = require('./db');
const { isOwner } = require('./auth');
const { getBody, getSenderNumber } = require('./wa-utils');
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

  const { sock, ready } = await createClient();
  const registry = createRegistry(config);
  const db = getDb(path.join(__dirname, '..', config.db_path));
  const planStore = new PlanStore();

  const ownerJid = config.owner_number;

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      try {
        const fromMe = !!(msg.key && msg.key.fromMe);
        const senderNumber = getSenderNumber(msg);
        let isOwnerMsg = fromMe;
        if (!isOwnerMsg) {
          isOwnerMsg = isOwner(msg, ownerJid, senderNumber);
        }
        if (!isOwnerMsg) continue;

        const text = getBody(msg);
        const parsed = parseCommand(text);
        if (!parsed) continue;

        const chatJid = (msg.key && msg.key.remoteJid) || ownerJid;
        const reply = async (t) => {
          await sock.sendMessage(chatJid, { text: t }, { quoted: msg });
        };

        const ctx = { sock, registry, db, config, msg, planStore, reply };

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
    }
  });

  await ready;

  await notifyInterrupted({ sock, db, owner: ownerJid });
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
