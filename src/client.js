const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode-terminal');

async function createClient() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

  const sock = makeWASocket({
    auth: state,
    markOnlineOnConnect: true
  });

  sock.ev.on('creds.update', saveCreds);

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  sock.ev.on('connection.update', (update) => {
    const { connection, qr } = update;
    if (qr) {
      console.log('Scan QR ini dengan WhatsApp Anda (Menu > Perangkat Tertaut):');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      console.log('Client is ready.');
      readyResolve();
    }
  });

  return { sock, ready, DisconnectReason, Boom };
}

module.exports = { createClient };
