const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { mediaType, downloadMedia } = require('../src/media');

test('mediaType returns text for chat/text', () => {
  assert.strictEqual(mediaType({ type: 'chat' }), 'text');
  assert.strictEqual(mediaType({ type: 'text' }), 'text');
});

test('mediaType returns image for image/video/sticker', () => {
  assert.strictEqual(mediaType({ type: 'image' }), 'image');
  assert.strictEqual(mediaType({ type: 'video' }), 'image');
  assert.strictEqual(mediaType({ type: 'sticker' }), 'image');
});

test('mediaType returns document for document/audio/ptt', () => {
  assert.strictEqual(mediaType({ type: 'document' }), 'document');
  assert.strictEqual(mediaType({ type: 'audio' }), 'document');
  assert.strictEqual(mediaType({ type: 'ptt' }), 'document');
});

test('downloadMedia writes file and returns info', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeMsg = {
    async downloadMedia() {
      return { data: Buffer.from('hello').toString('base64'), mimetype: 'image/png', filename: 'pic.png' };
    }
  };
  const info = await downloadMedia(fakeMsg, dir, 'b1');
  assert.ok(info);
  assert.strictEqual(info.mimetype, 'image/png');
  assert.ok(fs.existsSync(info.filePath));
  assert.strictEqual(fs.readFileSync(info.filePath, 'utf8'), 'hello');
});

test('downloadMedia returns null when no media', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const fakeMsg = { async downloadMedia() { return null; } };
  const info = await downloadMedia(fakeMsg, dir, 'b1');
  assert.strictEqual(info, null);
});
