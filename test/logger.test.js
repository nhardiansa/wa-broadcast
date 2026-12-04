const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const logger = require('../src/logger');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'log-')), 'bot.err.log');
}

test('redact hides phone numbers and jids', () => {
  assert.strictEqual(logger.redact('kirim ke 6281234567890 gagal'), 'kirim ke <nomor> gagal');
  assert.strictEqual(logger.redact('jid 6281234567890@s.whatsapp.net'), 'jid <jid>');
});

test('error writes the file only when called', () => {
  const file = tmpFile();
  logger.setLogFile(file, true);
  assert.strictEqual(fs.existsSync(file), false);

  const originalError = console.error;
  console.error = () => {};
  try {
    logger.error('Koneksi gagal.', new Error('boom 6281234567890'));
  } finally {
    console.error = originalError;
  }

  assert.strictEqual(fs.existsSync(file), true);
  const content = fs.readFileSync(file, 'utf8');
  assert.match(content, /Koneksi gagal\./);
  assert.match(content, /boom <nomor>/);
  assert.ok(!content.includes('6281234567890'));
});

test('error survives an unwritable log file', () => {
  logger.setLogFile(path.join('tidak-ada', 'sub', 'bot.err.log'), true);
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.doesNotThrow(() => logger.error('gagal', new Error('x')));
  } finally {
    console.error = originalError;
  }
});

test('silentLogger swallows every baileys log level', () => {
  const l = logger.silentLogger();
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
    assert.doesNotThrow(() => l[level]('x'));
  }
  assert.strictEqual(l.child(), l);
});
