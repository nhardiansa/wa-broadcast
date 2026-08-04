const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { mediaType, downloadMedia, mimeToExt } = require('../src/media');

test('mediaType returns text for conversation/extendedTextMessage', () => {
  assert.strictEqual(mediaType({ message: { conversation: 'hi' } }), 'text');
  assert.strictEqual(mediaType({ message: { extendedTextMessage: { text: 'hi' } } }), 'text');
});

test('mediaType returns image for image/video/sticker', () => {
  assert.strictEqual(mediaType({ message: { imageMessage: {} } }), 'image');
  assert.strictEqual(mediaType({ message: { videoMessage: {} } }), 'image');
  assert.strictEqual(mediaType({ message: { stickerMessage: {} } }), 'image');
});

test('mediaType returns document for document/audio', () => {
  assert.strictEqual(mediaType({ message: { documentMessage: {} } }), 'document');
  assert.strictEqual(mediaType({ message: { audioMessage: {} } }), 'document');
});

test('mimeToExt maps known mimes', () => {
  assert.strictEqual(mimeToExt('image/png'), '.png');
  assert.strictEqual(mimeToExt('application/pdf'), '.pdf');
  assert.strictEqual(mimeToExt('unknown/type'), '');
});

test('downloadMedia writes file for image message', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeDownloader = async () => Buffer.from('hello');
  const msg = {
    message: { imageMessage: { mimetype: 'image/png', fileName: 'pic.png' } }
  };
  const sock = { updateMediaMessage: async () => {} };
  const info = await downloadMedia(msg, sock, dir, 'b1', fakeDownloader);
  assert.ok(info);
  assert.strictEqual(info.mimetype, 'image/png');
  assert.ok(fs.existsSync(info.filePath));
  assert.strictEqual(fs.readFileSync(info.filePath, 'utf8'), 'hello');
});

test('downloadMedia returns null for text message', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeDownloader = async () => Buffer.from('hello');
  const msg = { message: { conversation: 'just text' } };
  const sock = { updateMediaMessage: async () => {} };
  const info = await downloadMedia(msg, sock, dir, 'b1', fakeDownloader);
  assert.strictEqual(info, null);
});
