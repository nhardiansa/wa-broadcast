const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');

const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

function findChrome() {
  for (const p of CHROME_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function createClient() {
  const executablePath = findChrome();
  const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: executablePath ? { executablePath, args: ['--no-sandbox', '--disable-setuid-sandbox'] } : undefined,
    bypassCSP: true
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
