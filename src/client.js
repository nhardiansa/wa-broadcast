const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode-terminal');

async function createClient() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Baileys version: ${version}${isLatest ? '' : ' (not latest)'}`);

  const sock = makeWASocket({
    version,
    auth: state,
    markOnlineOnConnect: true
  });

  sock.ev.on('creds.update', saveCreds);

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('Scan QR ini dengan WhatsApp Anda (Menu > Perangkat Tertaut):');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('Client is ready.');
      readyResolve();
    } else if (connection === 'close') {
      const shouldReconnect = (lastDisconnect && lastDisconnect.error)
        ? (lastDisconnect.error instanceof Boom ? lastDisconnect.error.output.statusCode : '') !== DisconnectReason.loggedOut
        : true;
      if (shouldReconnect) {
        console.log('Disconnected, reconnecting...');
        setTimeout(() => process.exit(0), 1000);
      } else {
        console.log('Logged out. Hapus auth_info_baileys/ lalu scan QR lagi.');
      }
    }
  });

  return { sock, ready };
}

module.exports = { createClient };
