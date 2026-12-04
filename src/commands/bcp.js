const { getQuotedMsg } = require('../wa-utils');
const { isPrivateOwnerChat } = require('../auth');
const { estimateRange, formatDur } = require('./broadcast');
const snapshot = require('../registry/contacts-snapshot');

const MAX_ENTRY_CHARS = 2800;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatSyncTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function chunkEntries(lines) {
  const parts = [];
  let current = [];
  let size = 0;
  for (const line of lines) {
    if (current.length && size + line.length + 1 > MAX_ENTRY_CHARS) {
      parts.push(current);
      current = [];
      size = 0;
    }
    current.push(line);
    size += line.length + 1;
  }
  if (current.length) parts.push(current);
  return parts;
}

function buildPreview({ rows, stats, syncedAt, minSec, maxSec }) {
  const entries = rows.map((r, i) => (r.name ? `${i + 1}. ${r.name} — ${r.number}` : `${i + 1}. ${r.number}`));
  const chunks = chunkEntries(entries);
  return chunks.map((lines, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === chunks.length - 1;
    const suffix = chunks.length > 1 ? ` — bagian ${idx + 1}/${chunks.length}` : '';
    const out = [
      `Rencana broadcast personal — ${rows.length} penerima (sync: ${formatSyncTime(syncedAt)})${suffix}`
    ];
    if (isFirst) out.push(`Dilewati: ${stats.duplicates || 0} duplikat, ${stats.invalid || 0} nomor tidak valid.`);
    out.push('', ...lines);
    if (isLast) {
      const est = estimateRange(rows.length, minSec, maxSec);
      const duration = rows.length <= 1 ? 'segera' : `${formatDur(est.minTotal)}-${formatDur(est.maxTotal)}`;
      out.push('', `Perkiraan waktu: ${duration}.`, '', 'Reply !yes untuk kirim, !cancel untuk batal.');
    }
    return out.join('\n');
  });
}

async function handleBcp({ sock, msg, reply, config, planStore, lidMap }) {
  if (!isPrivateOwnerChat(msg, sock, config, lidMap)) {
    await reply('!bcp hanya bisa dipakai dari chat pribadi.');
    return;
  }

  const quoted = getQuotedMsg(msg);
  if (!quoted) {
    await reply('Reply pesan konten dengan !bcp.');
    return;
  }

  const cacheFile = config.contacts_cache_file || 'data/contacts-cache.json';
  const snap = snapshot.read(cacheFile);
  if (!snap) {
    await reply('Belum ada daftar personal. Jalankan !sync dulu.');
    return;
  }
  if (snap.stale) {
    await reply('Daftar personal ditandai kedaluwarsa karena sync terakhir gagal. Jalankan !sync dulu.');
    return;
  }
  const rows = snap.rows.filter(r => r && r.number);
  if (!rows.length) {
    const sheet = config.contacts_sheet_name || 'Personal Broadcast Contacts';
    await reply(`Daftar personal kosong. Isi tab "${sheet}" lalu jalankan !sync.`);
    return;
  }

  const chatJid = msg.key.remoteJid;
  const plan = planStore.create({
    owner: chatJid,
    contentMessage: quoted,
    type: 'contact',
    recipients: rows,
    revision: snap.revision,
    chatJid
  });

  const parts = buildPreview({
    rows,
    stats: snap.stats || {},
    syncedAt: snap.synced_at,
    minSec: config.delay_min_sec,
    maxSec: config.delay_max_sec
  });

  let lastId = null;
  try {
    for (const text of parts) {
      const sent = await reply(text);
      const id = sent && sent.key && sent.key.id;
      if (!id) throw new Error('pesan terkirim tanpa id');
      plan.previewMessageIds.push(id);
      lastId = id;
    }
  } catch (err) {
    planStore.cancel(plan.id, 'Pratinjau gagal dikirim.');
    await reply(`Gagal mengirim pratinjau: ${err.message}. Ulangi !bcp.`);
    return;
  }

  planStore.setPlanMessageId(plan.id, lastId);
  planStore.markPending(plan.id);
}

module.exports = { handleBcp, buildPreview };
