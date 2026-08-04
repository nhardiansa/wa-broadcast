function findInterruptedBroadcasts(db) {
  return db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
}

async function notifyInterrupted({ sock, db, owner }) {
  const list = findInterruptedBroadcasts(db);
  for (const b of list) {
    const text = `Ditemukan broadcast tertunda tag "${b.tag}" (${b.sent}/${b.total} terkirim). Reply !resume untuk lanjut, !abort untuk batal.`;
    await sock.sendMessage(owner, { text });
  }
}

module.exports = { findInterruptedBroadcasts, notifyInterrupted };
