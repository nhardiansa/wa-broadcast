const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

function createClient() {
  const client = new Client({
    authStrategy: new LocalAuth()
  });

  let readyResolve;
  const ready = new Promise(resolve => { readyResolve = resolve; });

  client.on('qr', (qr) => {
    qrcode.generate(qr, { small: true });
  });

  client.on('ready', () => {
    console.log('Client is ready.');
    readyResolve();
  });

  client.on('auth_failure', (msg) => {
    console.error('Auth failure:', msg);
  });

  client.on('disconnected', (reason) => {
    console.warn('Disconnected:', reason);
  });

  return { client, ready };
}

module.exports = { createClient };
