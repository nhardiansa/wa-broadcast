const fs = require('fs');
const path = require('path');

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

function mediaType(message) {
  const t = message && message.type;
  if (t === 'chat' || t === 'text') return 'text';
  if (t === 'image' || t === 'video' || t === 'sticker') return 'image';
  if (t === 'document' || t === 'audio' || t === 'ptt') return 'document';
  return 'text';
}

function safeName(name) {
  return String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function downloadMedia(message, mediaDir, key) {
  const media = await message.downloadMedia();
  if (!media) return null;
  fs.mkdirSync(mediaDir, { recursive: true });
  const original = media.filename || `media${mimeToExt(media.mimetype)}`;
  const filename = `${key}_${safeName(original)}`;
  const filePath = path.join(mediaDir, filename);
  fs.writeFileSync(filePath, Buffer.from(media.data, 'base64'));
  return { filePath, mimetype: media.mimetype, filename: original };
}

module.exports = { mediaType, downloadMedia, mimeToExt };
