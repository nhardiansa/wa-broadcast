function isOwner(msg, ownerNumber, senderNumber) {
  if (msg.key && msg.key.fromMe) return true;
  if (senderNumber) return `${senderNumber}@c.us` === ownerNumber;
  return false;
}

function jidNumber(jid) {
  const user = String(jid || '').split('@')[0].split(':')[0];
  return user || null;
}

// Hanya self-chat akun bot atau DM owner <-> bot yang boleh memakai !bcp.
function isPrivateOwnerChat(msg, sock, config, lidMap) {
  const jid = msg && msg.key && msg.key.remoteJid;
  if (!jid) return false;
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return false;

  const target = jidNumber(jid);
  if (!target) return false;

  const user = (sock && sock.user) || {};
  const ownIds = [jidNumber(user.id), jidNumber(user.lid)].filter(Boolean);
  if (ownIds.includes(target)) return true;

  const resolved = jid.endsWith('@lid') ? (lidMap && lidMap[target]) : target;
  const owner = jidNumber(config && config.owner_number);
  return !!(owner && resolved === owner);
}

module.exports = { isOwner, isPrivateOwnerChat };
