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
const logger = require('./logger');

logger.installConsoleFilter();

const configPath = path.join(__dirname, '..', 'config.json');
const config = loadConfig(configPath);
const registry = createRegistry(config);
const contactsRegistry = createContactsRegistry(config);
const db = getDb(path.join(__dirname, '..', config.db_path));
const lidMap = loadLidMap(path.join(__dirname, '..', AUTH_DIR));

function describeClose(statusCode) {
  if (statusCode === 405) return 'WhatsApp menolak versi WhatsApp Web bot (405). Perbarui Baileys.';
  if (statusCode === 401) return 'Sesi berakhir. Hapus auth_info_baileys lalu scan QR baru.';
  if (statusCode === 403) return 'Akses ditolak WhatsApp (403).';
  if (statusCode === 408 || statusCode === 428) return 'Koneksi terputus sementara.';
  if (statusCode === 440) return 'Sesi dipakai perangkat lain.';
  if (statusCode === 503) return 'Layanan WhatsApp tidak tersedia.';
  return `Koneksi terputus${statusCode ? ` (kode ${statusCode})` : ''}.`;
}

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
        logger.error('Gagal memproses pesan masuk.', err);
      }
    }
  });

  let lastCloseMessage = null;
  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection !== 'close') return;
    const statusCode = (lastDisconnect && lastDisconnect.error instanceof Boom)
      ? lastDisconnect.error.output.statusCode
      : undefined;
    if (statusCode === DisconnectReason.loggedOut) {
      logger.log('Sesi berakhir. Hapus folder auth_info_baileys lalu jalankan ulang untuk QR baru.');
      return;
    }
    const message = describeClose(statusCode);
    if (message !== lastCloseMessage) {
      logger.error(`${message} Mencoba menyambung ulang.`, lastDisconnect && lastDisconnect.error);
      lastCloseMessage = message;
    }
    setTimeout(connect, 3000);
  });

  await ready;
  lastCloseMessage = null;
  await notifyInterrupted({ sock, db, owner: ownerJid });
}

logger.log('Memulai bot WhatsApp...');
connect().catch(err => {
  logger.error('Bot berhenti karena error fatal.', err);
  process.exit(1);
});
