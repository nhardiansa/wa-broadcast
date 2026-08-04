const fs = require('fs');

async function sendOne(sock, broadcast, item) {
  if (broadcast.content_type === 'text') {
    await sock.sendMessage(item.group_id, { text: broadcast.content_text });
  } else {
    const filePath = broadcast.media_cache_path;
    const caption = broadcast.content_text || undefined;
    if (broadcast.content_type === 'image') {
      await sock.sendMessage(item.group_id, {
        image: { url: filePath },
        caption
      });
    } else {
      await sock.sendMessage(item.group_id, {
        document: { url: filePath },
        fileName: broadcast.media_filename || undefined,
        mimetype: broadcast.media_mimetype || undefined,
        caption
      });
    }
  }
}

module.exports = { sendOne };
