const path = require('path');
const { loadConfig } = require('./config');
const { createClient, AUTH_DIR } = require('./client');
const { createRegistry, createContactsRegistry } = require('./registry');
const { getDb } = require('./db');
const { isOwner } = require('./auth');
const { getBody, getSenderNumber } = require('./wa-utils');
const { loadLidMap } = require('./lidmap');
const { parseCommand } = require('./commands/parser');
const { PlanStore } = require('./commands/plans');
const { handleSync } = require('./commands/sync');
const { handleMigrate } = require('./commands/migrate');
const { handleBroadcast } = require('./commands/broadcast');
const { handleBcp } = require('./commands/bcp');
const { handleYes, handleCancel, handleResume, handleAbort } = require('./commands/confirm');
const { handleHelp, handleGroupTags } = require('./commands/help');
const { notifyInterrupted } = require('./broadcast/resume');

const configPath = path.join(__dirname, '..', 'config.json');
const config = loadConfig(configPath);
const registry = createRegistry(config);
const contactsRegistry = createContactsRegistry(config);
const db = getDb(path.join(__dirname, '..', config.db_path));
const lidMap = loadLidMap(path.join(__dirname, '..', AUTH_DIR));

async function connect() {
  const planStore = new PlanStore();
  const { sock, ready, DisconnectReason, Boom } = await createClient();
  const ownerJid = config.owner_number;

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      try {
        const fromMe = !!(msg.key && msg.key.fromMe);
        const senderNumber = getSenderNumber(msg, lidMap);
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
          return sock.sendMessage(chatJid, { text: t }, { quoted: msg });
        };

        const ctx = { sock, registry, contactsRegistry, db, config, msg, planStore, reply, lidMap };

        switch (parsed.command) {
          case '!sync':
            await handleSync(ctx);
            break;
          case '!broadcast':
            await handleBroadcast(ctx);
            break;
          case '!bcp':
            await handleBcp(ctx);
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
          case '!migrate':
            await handleMigrate(ctx);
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

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      const statusCode = (lastDisconnect && lastDisconnect.error instanceof Boom)
        ? lastDisconnect.error.output.statusCode
        : undefined;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        console.log('Disconnected, reconnecting in 3s...');
        setTimeout(connect, 3000);
      } else {
        console.log('Logged out. Hapus folder auth_info_baileys/ lalu jalankan ulang untuk QR baru.');
      }
    }
  });

  await ready;
  await notifyInterrupted({ sock, db, owner: ownerJid });
}

connect().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
