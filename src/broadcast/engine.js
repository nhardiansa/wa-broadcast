function randomDelay(minSec, maxSec) {
  const lo = Math.min(minSec, maxSec);
  const hi = Math.max(minSec, maxSec);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runBroadcast({ db, broadcastId, delayMin, delayMax, sendFn, onProgress }) {
  const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
  if (!b) throw new Error(`broadcast ${broadcastId} not found`);
  const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id = ? AND status = ?').all(broadcastId, 'pending');
  let sent = b.sent;
  let failed = b.failed;
  let isFirst = sent === 0 && failed === 0;

  for (const item of items) {
    if (!isFirst) await sleep(randomDelay(delayMin, delayMax) * 1000);
    isFirst = false;
    try {
      await sendFn(b, item);
      sent++;
      db.prepare('UPDATE broadcast_items SET status = ?, sent_at = ? WHERE id = ?')
        .run('sent', new Date().toISOString(), item.id);
      db.prepare('UPDATE broadcasts SET sent = ? WHERE id = ?').run(sent, broadcastId);
      if (onProgress) await onProgress({ ok: true, group: item.group_name, sent, failed, total: b.total });
    } catch (err) {
      failed++;
      const msg = String((err && err.message) || err);
      db.prepare('UPDATE broadcast_items SET status = ?, error = ? WHERE id = ?')
        .run('failed', msg, item.id);
      db.prepare('UPDATE broadcasts SET failed = ? WHERE id = ?').run(failed, broadcastId);
      if (onProgress) await onProgress({ ok: false, group: item.group_name, error: msg, sent, failed, total: b.total });
    }
  }

  db.prepare('UPDATE broadcasts SET status = ?, completed_at = ? WHERE id = ?')
    .run('completed', new Date().toISOString(), broadcastId);
}

module.exports = { runBroadcast, randomDelay, sleep };
