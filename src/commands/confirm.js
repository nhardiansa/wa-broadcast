const { downloadMedia, mediaType } = require('../media');
const { runBroadcast } = require('../broadcast/engine');
const { sendOne } = require('../broadcast/sender');

async function handleYes({ client, msg, planStore, db, config, sendFn }) {
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan rencana broadcast dengan !yes.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const plan = planStore.getByPlanMessageId(quoted.id._serialized);
  if (!plan) {
    await msg.reply('Tidak ada broadcast menunggu konfirmasi.');
    return;
  }
  if (plan.status !== 'pending') {
    await msg.reply('Rencana ini sudah tidak aktif.');
    return;
  }
  planStore.confirm(plan.id);

  const contentMsg = plan.contentMessage;
  const type = mediaType(contentMsg);
  const text = type === 'text' ? contentMsg.body : (contentMsg.caption || contentMsg.body || '');

  let mediaInfo = null;
  if (type !== 'text') {
    try {
      mediaInfo = await downloadMedia(contentMsg, config.media_dir, Date.now());
    } catch (err) {
      await msg.reply(`Gagal mengunduh media: ${err.message}. Broadcast dibatalkan.`);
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
    type === 'text' ? text : null,
    mediaInfo ? mediaInfo.filePath : null,
    mediaInfo ? mediaInfo.mimetype : null,
    mediaInfo ? mediaInfo.filename : null,
    plan.groups.length,
    contentMsg.id._serialized,
    now
  );
  const broadcastId = res.lastInsertRowid;

  const itemStmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, ?)');
  const insertItems = db.transaction((groups) => {
    for (const g of groups) itemStmt.run(broadcastId, g.id, g.name, 'pending');
  });
  insertItems(plan.groups);

  planStore.remove(plan.id);

  const sender = sendFn || ((b, item) => sendOne(client, b, item));
  try {
    await runBroadcast({
      db, broadcastId,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onProgress: async (info) => {
        const mark = info.ok ? '✓' : '✗';
        const line = info.ok
          ? `[${info.sent}/${info.total}] ${mark} ${info.group}`
          : `[${info.sent + info.failed}/${info.total}] ${mark} ${info.group} — ${info.error}`;
        await msg.reply(line);
      }
    });
    const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
    await msg.reply(`Selesai: ${b.sent} terkirim, ${b.failed} gagal.`);
  } catch (err) {
    await msg.reply(`Broadcast error: ${err.message}`);
  }
}

async function handleCancel({ msg, planStore }) {
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan rencana dengan !cancel.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const plan = planStore.getByPlanMessageId(quoted.id._serialized);
  if (plan) {
    planStore.cancel(plan.id);
    planStore.remove(plan.id);
    await msg.reply('Dibatalkan.');
  } else {
    await msg.reply('Tidak ada rencana yang bisa dibatalkan.');
  }
}

async function handleResume({ client, msg, db, config, sendFn }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await msg.reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  await msg.reply(`Melanjutkan broadcast tag "${b.tag}" (${b.sent}/${b.total})...`);
  const sender = sendFn || ((bb, item) => sendOne(client, bb, item));
  try {
    await runBroadcast({
      db, broadcastId: b.id,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onProgress: async (info) => {
        const mark = info.ok ? '✓' : '✗';
        const line = info.ok
          ? `[${info.sent}/${info.total}] ${mark} ${info.group}`
          : `[${info.sent + info.failed}/${info.total}] ${mark} ${info.group} — ${info.error}`;
        await msg.reply(line);
      }
    });
    const bb = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(b.id);
    await msg.reply(`Selesai: ${bb.sent} terkirim, ${bb.failed} gagal.`);
  } catch (err) {
    await msg.reply(`Broadcast error: ${err.message}`);
  }
}

async function handleAbort({ msg, db }) {
  const list = db.prepare('SELECT * FROM broadcasts WHERE status = ?').all('in_progress');
  if (!list.length) {
    await msg.reply('Tidak ada broadcast tertunda.');
    return;
  }
  const b = list[list.length - 1];
  db.prepare("UPDATE broadcast_items SET status = 'skipped' WHERE broadcast_id = ? AND status = 'pending'").run(b.id);
  db.prepare("UPDATE broadcasts SET status = 'aborted', completed_at = ? WHERE id = ?").run(new Date().toISOString(), b.id);
  await msg.reply(`Broadcast tag "${b.tag}" dibatalkan. ${b.sent} sudah terkirim.`);
}

module.exports = { handleYes, handleCancel, handleResume, handleAbort };
