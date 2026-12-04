const { downloadMedia, mediaType } = require('../media');
const { runBroadcast, isEngineRunning } = require('../broadcast/engine');
const { sendOne } = require('../broadcast/sender');
const { getQuotedMsg, getBody } = require('../wa-utils');
const { isPrivateOwnerChat } = require('../auth');
const { fromJid } = require('../registry/phone');
const snapshot = require('../registry/contacts-snapshot');
const { createDeliveryTracker } = require('../registry/delivery-status');

const BUSY_MSG = 'Masih ada broadcast yang belum selesai. Jalankan !resume atau !abort dulu.';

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

function findRunning(db) {
  return db.prepare("SELECT * FROM broadcasts WHERE status = 'in_progress'").all();
}

function describeBroadcast(b) {
  return b.target_type === 'contact' ? 'personal' : `tag "${b.tag}"`;
}

async function prepareContent({ plan, sock, config, downloadMediaFn }) {
  const contentMsg = plan.contentMessage;
  const type = mediaType(contentMsg);
  const text = getBody(contentMsg);
  if (type === 'text') return { type, text, mediaInfo: null };
  const dl = downloadMediaFn || ((m, s, dir, key) => downloadMedia(m, s, dir, key));
  const mediaInfo = await dl(contentMsg, sock, config.media_dir, Date.now());
  return { type, text, mediaInfo };
}

function createBroadcast(db, { plan, targetType, type, text, mediaInfo, items }) {
  const now = new Date().toISOString();
  const res = db.prepare(
    `INSERT INTO broadcasts (tag, target_type, status, content_type, content_text, media_cache_path, media_mimetype, media_filename, total, sent, failed, replied_message_id, created_at)
     VALUES (?, ?, 'in_progress', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  ).run(
    targetType === 'contact' ? '' : plan.tag,
    targetType,
    type,
    type === 'text' ? text : (text || null),
    mediaInfo ? mediaInfo.filePath : null,
    mediaInfo ? mediaInfo.mimetype : null,
    mediaInfo ? mediaInfo.filename : null,
    items.length,
    (plan.contentMessage.key && plan.contentMessage.key.id) || null,
    now
  );
  const broadcastId = res.lastInsertRowid;
  const itemStmt = db.prepare('INSERT INTO broadcast_items (broadcast_id, group_id, group_name, status) VALUES (?, ?, ?, ?)');
  db.transaction(() => {
    for (const it of items) itemStmt.run(broadcastId, it.id, it.name, 'pending');
  })();
  return broadcastId;
}

function finishReport(db, broadcastId, tracker) {
  const b = db.prepare('SELECT * FROM broadcasts WHERE id = ?').get(broadcastId);
  const unknown = db.prepare("SELECT * FROM broadcast_items WHERE broadcast_id = ? AND status = 'sending'").all(broadcastId);
  const lines = [`Selesai: ${b.sent} terkirim, ${b.failed} gagal.`];
  if (unknown.length) {
    lines.push(`Hasil tidak diketahui untuk ${unknown.length} penerima: ${unknown.map(i => i.group_name).join(', ')}. Tidak dikirim ulang otomatis.`);
  }
  if (tracker && tracker.failures.length) {
    const reasons = [...new Set(tracker.failures.map(f => f.error))].join('; ');
    lines.push(`⚠️ Status di spreadsheet tidak lengkap: ${tracker.failures.length} status gagal ditulis (${reasons}). Status di database tetap benar.`);
  }
  if (tracker && tracker.missing.size) {
    lines.push(`⚠️ ${tracker.missing.size} nomor tidak ditemukan di spreadsheet; statusnya tidak tertulis.`);
  }
  return lines;
}

function trackerFor(ctx, targetType) {
  return createDeliveryTracker({ registry: ctx.contactsRegistry, targetType });
}

async function handleYes(ctx) {
  const { sock, msg, planStore, db, config, reply } = ctx;
  const quoted = getQuotedMsg(msg);
  if (!quoted) {
    await reply('Reply pesan rencana broadcast dengan !yes.');
    return;
  }
  const plan = planStore.getByPlanMessageId(quoted.key.id);
  if (!plan) {
    const partial = planStore.findByPreviewMessageId(quoted.key.id);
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
    await handleContactYes(ctx, plan);
    return;
  }
  if (findRunning(db).length) {
    await reply(BUSY_MSG);
    return;
  }
  planStore.confirm(plan.id);

  let content;
  try {
    content = await prepareContent({ plan, sock, config, downloadMediaFn: ctx.downloadMediaFn });
  } catch (err) {
    await reply(`Gagal mengunduh media: ${err.message}. Broadcast dibatalkan.`);
    planStore.cancel(plan.id);
    planStore.remove(plan.id);
    return;
  }

  const items = plan.groups.map(g => ({ id: g.id, name: g.name }));
  const broadcastId = createBroadcast(db, { plan, targetType: 'group', ...content, items });
  planStore.remove(plan.id);

  const sender = ctx.sendFn || ((broadcast, item) => sendOne(sock, broadcast, item));
  try {
    await runBroadcast({
      db, broadcastId,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onProgress: makeOnProgress(reply)
    });
    await reply(finishReport(db, broadcastId).join('\n'));
  } catch (err) {
    await reply(`Broadcast error: ${err.message}`);
  }
}

async function handleContactYes(ctx, plan) {
  const { sock, msg, planStore, db, config, reply, contactsRegistry, lidMap } = ctx;

  if (!isPrivateOwnerChat(msg, sock, config, lidMap)) {
    await reply('Konfirmasi broadcast personal hanya bisa dari chat pribadi.');
    return;
  }
  if (msg.key.remoteJid !== plan.chatJid) {
    await reply('Konfirmasi harus dari chat tempat pratinjau dibuat.');
    return;
  }

  const cacheFile = config.contacts_cache_file || 'data/contacts-cache.json';
  const snap = snapshot.read(cacheFile);
  if (!snap || snap.stale || snap.revision !== plan.revision) {
    planStore.cancel(plan.id, 'Daftar personal berubah.');
    planStore.remove(plan.id);
    await reply('Daftar personal berubah. Jalankan !sync lalu buat !bcp baru.');
    return;
  }
  if (findRunning(db).length) {
    await reply(BUSY_MSG);
    return;
  }
  if (!contactsRegistry) {
    await reply('Registry kontak belum siap; konfirmasi dibatalkan.');
    return;
  }

  const recipients = plan.recipients || [];
  try {
    const cleared = await contactsRegistry.clearDelivery(recipients);
    const missing = (cleared && cleared.missing) || [];
    if (missing.length) {
      planStore.cancel(plan.id, 'Nomor tidak ditemukan saat mengosongkan status.');
      planStore.remove(plan.id);
      await reply(`Gagal mengosongkan status lama: ${missing.length} nomor tidak ditemukan di tab personal. Jalankan !sync lalu buat !bcp baru.`);
      return;
    }
  } catch (err) {
    planStore.cancel(plan.id, 'Gagal mengosongkan status lama.');
    planStore.remove(plan.id);
    await reply(`Gagal mengosongkan status lama: ${err.message}. Broadcast tidak dimulai.`);
    return;
  }

  let content;
  try {
    content = await prepareContent({ plan, sock, config, downloadMediaFn: ctx.downloadMediaFn });
  } catch (err) {
    await reply(`Gagal mengunduh media: ${err.message}. Broadcast dibatalkan.`);
    planStore.cancel(plan.id);
    planStore.remove(plan.id);
    return;
  }

  const items = recipients.map(r => ({ id: r.jid, name: r.name || r.number }));
  const broadcastId = createBroadcast(db, { plan, targetType: 'contact', ...content, items });
  planStore.remove(plan.id);

  const tracker = trackerFor(ctx, 'contact');
  const sender = ctx.sendFn || ((broadcast, item) => sendOne(sock, broadcast, item));
  try {
    await runBroadcast({
      db, broadcastId,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onItemDone: async ({ item, ok }) => { await tracker.write(fromJid(item.group_id), ok); },
      onProgress: makeOnProgress(reply)
    });
    await reply(finishReport(db, broadcastId, tracker).join('\n'));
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

function pickInterrupted(db, reply) {
  const list = findRunning(db);
  if (!list.length) return null;
  if (list.length > 1) {
    reply(`Ada ${list.length} broadcast tertunda. Selesaikan atau hentikan manual sebelum melanjutkan.`);
    return null;
  }
  return list[0];
}

async function handleResume(ctx) {
  const { sock, msg, db, config, reply, contactsRegistry, lidMap } = ctx;
  if (isEngineRunning()) {
    await reply('Broadcast lain masih berjalan. Tunggu sampai selesai.');
    return;
  }
  const b = pickInterrupted(db, reply);
  if (!b) return;
  if (b.target_type === 'contact' && !isPrivateOwnerChat(msg, sock, config, lidMap)) {
    await reply('Broadcast personal hanya bisa dilanjutkan dari chat pribadi.');
    return;
  }

  await reply(`Melanjutkan broadcast ${describeBroadcast(b)} (${b.sent}/${b.total})...`);
  const tracker = b.target_type === 'contact' ? createDeliveryTracker({ registry: contactsRegistry, targetType: 'contact' }) : null;
  const sender = ctx.sendFn || ((broadcast, item) => sendOne(sock, broadcast, item));
  try {
    await runBroadcast({
      db, broadcastId: b.id,
      delayMin: config.delay_min_sec, delayMax: config.delay_max_sec,
      sendFn: sender,
      onItemDone: tracker
        ? async ({ item, ok }) => { await tracker.write(fromJid(item.group_id), ok); }
        : undefined,
      onProgress: makeOnProgress(reply)
    });
    await reply(finishReport(db, b.id, tracker).join('\n'));
  } catch (err) {
    await reply(`Broadcast error: ${err.message}`);
  }
}

async function handleAbort(ctx) {
  const { sock, msg, db, config, reply, lidMap } = ctx;
  const b = pickInterrupted(db, reply);
  if (!b) return;
  if (b.target_type === 'contact' && !isPrivateOwnerChat(msg, sock, config, lidMap)) {
    await reply('Broadcast personal hanya bisa dihentikan dari chat pribadi.');
    return;
  }
  db.prepare("UPDATE broadcast_items SET status = 'skipped' WHERE broadcast_id = ? AND status = 'pending'").run(b.id);
  db.prepare("UPDATE broadcasts SET status = 'aborted', completed_at = ? WHERE id = ?").run(new Date().toISOString(), b.id);
  await reply(`Broadcast ${describeBroadcast(b)} dihentikan. ${b.sent} sudah terkirim. Pengiriman berikutnya dibatalkan; pesan yang sedang dikirim tidak bisa ditarik.`);
}

module.exports = { handleYes, handleCancel, handleResume, handleAbort };
