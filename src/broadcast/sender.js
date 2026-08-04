const { MessageMedia } = require('whatsapp-web.js');

async function sendOne(client, broadcast, item) {
  if (broadcast.content_type === 'text') {
    await client.sendMessage(item.group_id, broadcast.content_text);
  } else {
    const media = MessageMedia.fromFilePath(broadcast.media_cache_path);
    await client.sendMessage(item.group_id, media, {
      caption: broadcast.content_text || undefined
    });
  }
}

module.exports = { sendOne };
