const fs = require('fs');
const path = require('path');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { getType } = require('./wa-utils');

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf'
};

function mimeToExt(mime) {
  return EXT_BY_MIME[mime] || '';
}

function safeName(name) {
  return String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function downloadMedia(msg, sock, mediaDir, key, downloader = downloadMediaMessage) {
  const type = getType(msg);
  let mimetype = '';
  let filename = '';
  if (type === 'image') {
    const im = msg.message.imageMessage || msg.message.videoMessage;
    mimetype = im.mimetype || 'image/jpeg';
    filename = im.fileName || `media${mimeToExt(mimetype)}`;
  } else if (type === 'document') {
    const dm = msg.message.documentMessage || msg.message.audioMessage;
    mimetype = dm.mimetype || 'application/octet-stream';
    filename = dm.fileName || `media${mimeToExt(mimetype)}`;
  } else {
    return null;
  }

  const buffer = await downloader(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
  if (!buffer) return null;

  fs.mkdirSync(mediaDir, { recursive: true });
  const outName = `${key}_${safeName(filename)}`;
  const filePath = path.join(mediaDir, outName);
  fs.writeFileSync(filePath, buffer);
  return { filePath, mimetype, filename };
}

const mediaType = getType;

module.exports = { downloadMedia, mimeToExt, mediaType };
