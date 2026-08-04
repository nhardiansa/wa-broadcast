async function isOwner(msg, ownerNumber) {
  if (msg.fromMe) return true;
  if (msg.from === ownerNumber || msg.author === ownerNumber) return true;
  try {
    const contact = await msg.getContact();
    const candidate = (contact.id && contact.id._serialized) || (contact.number ? contact.number + '@c.us' : null);
    if (candidate && candidate === ownerNumber) return true;
  } catch (e) {
    console.warn('[auth] getContact failed:', e.message);
  }
  return false;
}

module.exports = { isOwner };
