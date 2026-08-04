const { getContentType } = require('@whiskeysockets/baileys');

function getBody(msg) {
  if (!msg || !msg.message) return '';
  const type = getContentType(msg.message);
  if (!type) return '';
  const content = msg.message[type];
  if (typeof content === 'string') return content;
  if (content.text) return content.text;
  if (content.caption) return content.caption;
  return '';
}

function getType(msg) {
  if (!msg || !msg.message) return 'text';
  const type = getContentType(msg.message);
  if (type === 'conversation' || type === 'extendedTextMessage') return 'text';
  if (type === 'imageMessage' || type === 'videoMessage' || type === 'stickerMessage') return 'image';
  if (type === 'documentMessage' || type === 'audioMessage') return 'document';
  return 'text';
}

function getSenderNumber(msg, lidMap) {
  const jid = (msg.key && (msg.key.participant || msg.key.remoteJid)) || '';
  if (!jid) return null;
  const userPart = jid.split('@')[0];
  const number = userPart.split(':')[0];
  if (jid.endsWith('@lid')) {
    const resolved = lidMap && lidMap[number];
    return resolved || null;
  }
  return number || null;
}

function isGroup(msg) {
  const jid = msg.key && msg.key.remoteJid;
  return !!jid && jid.endsWith('@g.us');
}

function getQuotedMsg(msg) {
  const ext = msg.message && msg.message.extendedTextMessage;
  if (!ext || !ext.contextInfo || !ext.contextInfo.quotedMessage) return null;
  return {
    key: {
      id: ext.contextInfo.stanzaId,
      remoteJid: msg.key.remoteJid,
      participant: ext.contextInfo.participant
    },
    message: ext.contextInfo.quotedMessage
  };
}

module.exports = { getBody, getType, getSenderNumber, isGroup, getQuotedMsg };
