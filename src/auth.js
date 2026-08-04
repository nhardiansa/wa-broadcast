function isOwner(msg, ownerNumber) {
  return msg.from === ownerNumber || msg.author === ownerNumber;
}

module.exports = { isOwner };
