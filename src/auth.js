function isOwner(msg, ownerNumber) {
  if (msg.fromMe) return true;
  return msg.from === ownerNumber || msg.author === ownerNumber;
}

module.exports = { isOwner };
