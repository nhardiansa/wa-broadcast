const fs = require('fs');
const path = require('path');

const MAX_LOG_BYTES = 512 * 1024;
const MAX_STACK_LINES = 12;
const DEFAULT_LOG_FILE = 'bot.err.log';

let logFile = path.join(process.cwd(), DEFAULT_LOG_FILE);
let forceFile = false;

function setLogFile(file, force = false) {
  logFile = path.resolve(file);
  forceFile = force;
}

function getLogFile() {
  return logFile;
}

function stamp(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

function log(message) {
  console.log(`[${stamp()}] ${message}`);
}

// Nomor telepon dan isi pesan tidak boleh masuk file log.
function redact(text) {
  return String(text)
    .replace(/(\d{6,})@(s\.whatsapp\.net|g\.us|lid)/g, '<jid>')
    .replace(/\+?\d{10,15}/g, '<nomor>');
}

function errorDetail(err) {
  if (!err) return '';
  const text = (err && err.stack) || String(err);
  return redact(text.split('\n').slice(0, MAX_STACK_LINES).join('\n'));
}

function rotate() {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG_BYTES) {
      fs.renameSync(logFile, `${logFile}.1`);
    }
  } catch {
    // rotasi gagal bukan alasan menggagalkan bot
  }
}

function appendToFile(entry) {
  // Test runner menulis banyak error yang disengaja; jangan kotori folder proyek.
  if (process.env.NODE_TEST_CONTEXT && !forceFile) return;
  try {
    rotate();
    fs.appendFileSync(logFile, entry + '\n');
  } catch {
    // disk penuh / izin ditolak: jangan sampai bot crash karena log
  }
}

function error(summary, err) {
  console.error(`[${stamp()}] ${summary} Detail: ${path.basename(logFile)}`);
  appendToFile(`[${new Date().toISOString()}] ${summary}\n${errorDetail(err)}`);
}

function silentLogger() {
  const noop = () => {};
  return {
    level: 'silent',
    child() { return this; },
    trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop
  };
}

module.exports = { log, error, redact, silentLogger, setLogFile, getLogFile };
