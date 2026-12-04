const { downloadMedia, mediaType } = require('../media');
const { runBroadcast } = require('../broadcast/engine');
const { sendOne } = require('../broadcast/sender');
const { getQuotedMsg, getBody } = require('../wa-utils');

function makeOnProgress(reply) {
  return async (info) => {
    const mark = info.ok ? '✓' : '✗';
    const base = info.ok
      ? `[${info.sent}/${info.total}] ${mark} ${info.group}`
      : `[${info.sent + info.failed}/${info.total}] ${mark} ${info.group} — ${info.error}`;
    const tail = info.isLast ? '' : ` — delay ke berikutnya: ${info.delayNext} dtk`;
    await reply(base + tail);
  };
}

async function handleYes({ sock, msg, planStore, db, config, reply, sendFn, downloadMediaFn }) {
  const quoted = getQuotedMsg(msg);
  if (!quoted) {
    await reply('Reply pesan rencana broadcast dengan !yes.');
    return;
  }
  const quotedId = quoted.key.id;
  const plan = planStore.getByPlanMessageId(quotedId);
  if (!plan) {
    const partial = planStore.findByPreviewMessageId(quotedId);
    await reply(partial
      ? 'Reply pesan pratinjau terakhir untuk konfirmasi.'
      : 'Tidak ada broadcast menunggu konfirmasi.');
    return;
  }
  if (plan.status !== 'pending') {
    await reply('Rencana ini sudah tidak aktif.');
    return;
  }
  if (plan.type === 'contact') {
    // §6 mengganti cabang ini dengan validasi dan pengiriman personal.
    await reply('Konfirmasi broadcast personal belum tersedia.');
    return;
  }
  planStore.confirm(plan.id);

  const contentMsg = plan.contentMessage;
  const type = mediaType(contentMsg);
  const text = getBody(contentMsg);

  let mediaInfo = null;
  if (type !== 'text') {
    const dl = downloadMediaFn || ((m, s, dir, key) => downloadMedia(m, s, dir, key));
    try {
      mediaInfo = await dl(contentMsg, sock, config.media_dir, Date.now());
    } catch (err) {
      await reply(`Gagal mengunduh media: ${err.message}. Broadcast dibatalkan.`);
      planStore.cancel(plan.id);
      planStore.remove(plan.id);
      return;
    }
  }

  const now = new Date().toISOString();
  const res = db.prepare(
    `INSERT INTO broadcasts (tag, status, content_type, content_text, media_cache_path, media_mimetype, media_filename, total, sent, failed, replied_message_id, created_at)
     VALUES (?, 'in_progress', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  ).run(
    plan.tag, type,
    type === 'text' ? text : (text || null),
    mediaInfo ? mediaInfo.filePath : null,
    mediaInfo ? mediaInfo.mimetype : null,
    mediaInfo ? mediaInfo.filename : null,
    plan.groups.length,
    contentMsg.key.id || null,
    now
  );
  const broadcastId = res.lastInsertRowid;

  const itemStmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, ?)');
  const insertItems = db.transaction((groups) => {
    for (const g of groups) itemStmt.run(broadcastId, g.id, g.name, 'pending');
  });
  insertItems(plan.groups);

  planStore.remove(plan.id);

  const sender = sendFn || ((broadcast, item) => sendOne(sock, broadcast, item));
  try {
    await runBroadcast({
      db, broadcastId,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onProgress: makeOnProgress(reply)
    });
    const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
    await reply(`Selesai: ${b.sent} terkirim, ${b.failed} gagal.`);
  } catch (err) {
    await reply(`Broadcast error: ${err.message}`);
  }
}

async function handleCancel({ msg, planStore, reply }) {
  const quoted = getQuotedMsg(msg);
  if (!quoted) {
    await reply('Reply pesan rencana dengan !cancel.');
    return;
  }
  const plan = planStore.getByPlanMessageId(quoted.key.id);
  if (plan) {
    planStore.cancel(plan.id);
    planStore.remove(plan.id);
    await reply('Dibatalkan.');
  } else {
    await reply('Tidak ada rencana yang bisa dibatalkan.');
  }
}

async function handleResume({ sock, msg, db, config, reply, sendFn }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  await reply(`Melanjutkan broadcast tag "${b.tag}" (${b.sent}/${b.total})...`);
  const sender = sendFn || ((broadcast, item) => sendOne(sock, broadcast, item));
  try {
    await runBroadcast({
      db, broadcastId: b.id,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onProgress: makeOnProgress(reply)
    });
    const bb = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(b.id);
    await reply(`Selesai: ${bb.sent} terkirim, ${bb.failed} gagal.`);
  } catch (err) {
    await reply(`Broadcast error: ${err.message}`);
  }
}

async function handleAbort({ msg, db, reply }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  db.prepare("UPDATE broadcast_items SET status = 'skipped' WHERE broadcast_id = ? AND status = 'pending'").run(b.id);
  db.prepare("UPDATE broadcasts SET status = 'aborted', completed_at = ? WHERE id = ?").run(new Date().toISOString(), b.id);
  await reply(`Broadcast tag "${b.tag}" dibatalkan. ${b.sent} sudah terkirim.`);
}

module.exports = { handleYes, handleCancel, handleResume, handleAbort };
