function findInterruptedBroadcasts(db) {
  return db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
}

async function notifyInterrupted({ sock, db, owner }) {
  const list = findInterruptedBroadcasts(db);
  for (const b of list) {
    const pending = db.prepare("SELECT COUNT(*) AS c FROM broadcast_items WHERE broadcast_id = ? AND status = 'pending'").get(b.id).c;
    const unknown = db.prepare("SELECT group_name FROM broadcast_items WHERE broadcast_id = ? AND status = 'sending'").all(b.id);
    const label = b.target_type === 'contact' ? 'personal' : `tag "${b.tag}"`;
    let text = `Ditemukan broadcast tertunda ${label} (${b.sent}/${b.total} terkirim). Sisa ${pending} belum diproses.`;
    if (unknown.length) {
      text += ` Hasil tidak diketahui: ${unknown.map(u => u.group_name).join(', ')} (tidak dikirim ulang otomatis).`;
    }
    text += ' Reply !resume untuk lanjut, !abort untuk batal.';
    await sock.sendMessage(owner, { text });
  }
}

module.exports = { findInterruptedBroadcasts, notifyInterrupted };
