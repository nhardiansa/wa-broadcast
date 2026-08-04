function isOwner(msg, ownerNumber, senderNumber) {
  if (msg.key && msg.key.fromMe) return true;
  if (senderNumber) return `${senderNumber}@c.us` === ownerNumber;
  return false;
}

module.exports = { isOwner };
