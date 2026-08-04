const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');

async function createClient() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Baileys version: ${version}${isLatest ? '' : ' (not latest)'}`);

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: true,
    markOnlineOnConnect: true
  });

  sock.ev.on('creds.update', saveCreds);

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      console.log('Client is ready.');
      readyResolve();
    } else if (connection === 'close') {
      const shouldReconnect = (lastDisconnect && lastDisconnect.error)
        ? (lastDisconnect.error instanceof Boom ? lastDisconnect.error.output.statusCode : '') !== DisconnectReason.loggedOut
        : true;
      if (shouldReconnect) {
        console.log('Disconnected, reconnecting...');
        setTimeout(() => {
          process.exit(0);
        }, 1000);
      } else {
        console.log('Logged out. Scan QR again.');
      }
    }
  });

  return { sock, ready };
}

module.exports = { createClient };
