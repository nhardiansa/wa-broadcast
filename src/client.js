const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode-terminal');
const logger = require('./logger');

const AUTH_DIR = 'auth_info_baileys';

async function createClient() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  const sock = makeWASocket({
    auth: state,
    markOnlineOnConnect: true,
    logger: logger.silentLogger()
  });

  sock.ev.on('creds.update', saveCreds);

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  sock.ev.on('connection.update', (update) => {
    const { connection, qr } = update;
    if (qr) {
      logger.log('Menunggu pemindaian QR. WhatsApp > Perangkat tertaut > Tautkan perangkat.');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      logger.log('WhatsApp terhubung. Bot siap menerima perintah.');
      readyResolve();
    }
  });

  return { sock, ready, DisconnectReason, Boom };
}

module.exports = { createClient, AUTH_DIR };
