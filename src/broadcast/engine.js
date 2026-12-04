const logger = require('../logger');

function randomDelay(minSec, maxSec) {
  const lo = Math.min(minSec, maxSec);
  const hi = Math.max(minSec, maxSec);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let _engineRunning = false;

function isEngineRunning() {
  return _engineRunning;
}

async function runBroadcast({ db, broadcastId, delayMin, delayMax, sendFn, onProgress, onItemDone }) {
  if (_engineRunning) throw new Error('Masih ada broadcast yang berjalan.');
  const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
  if (!b) throw new Error(`broadcast ${broadcastId} not found`);
  _engineRunning = true;
  try {
    const items = db.prepare('SELECT * FROM broadcast_items WHERE broadcast_id = ? AND status = ?').all(broadcastId, 'pending');
    let sent = b.sent;
    let failed = b.failed;
    let isFirst = sent === 0 && failed === 0;
    let delayNext = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!isFirst) await sleep(delayNext * 1000);
      isFirst = false;
      const isLast = i === items.length - 1;

      const current = db.prepare('SELECT status FROM broadcasts WHERE id = ?').get(broadcastId);
      if (!current || current.status !== 'in_progress') break;

      // `sending` tercatat sebelum percobaan kirim; sisa `sending` = hasil tidak diketahui.
      db.prepare('UPDATE broadcast_items SET status = ? WHERE id = ?').run('sending', item.id);
      let ok = true;
      let errMsg = null;
      try {
        await sendFn(b, item);
        sent++;
        db.prepare('UPDATE broadcast_items SET status = ?, sent_at = ? WHERE id = ?')
          .run('sent', new Date().toISOString(), item.id);
        db.prepare('UPDATE broadcasts SET sent = ? WHERE id = ?').run(sent, broadcastId);
      } catch (err) {
        ok = false;
        failed++;
        errMsg = String((err && err.message) || err);
        db.prepare('UPDATE broadcast_items SET status = ?, error = ? WHERE id = ?')
          .run('failed', errMsg, item.id);
        db.prepare('UPDATE broadcasts SET failed = ? WHERE id = ?').run(failed, broadcastId);
      }
      delayNext = isLast ? null : randomDelay(delayMin, delayMax);

      if (onItemDone) {
        try {
          await onItemDone({ item, ok, error: errMsg });
        } catch (err) {
          logger.error('onItemDone gagal (status spreadsheet mungkin tidak tertulis).', err);
        }
      }
      if (onProgress) {
        try {
          await onProgress({ ok, group: item.group_name, error: errMsg, sent, failed, total: b.total, isLast, delayNext });
        } catch (err) {
          logger.error('Gagal mengirim progres ke chat.', err);
        }
      }
    }

    db.prepare("UPDATE broadcasts SET status = ?, completed_at = ? WHERE id = ? AND status = 'in_progress'")
      .run('completed', new Date().toISOString(), broadcastId);
  } finally {
    _engineRunning = false;
  }
}

module.exports = { runBroadcast, randomDelay, sleep, isEngineRunning };
