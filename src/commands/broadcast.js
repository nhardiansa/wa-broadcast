const { parseTagArg } = require('./parser');
const { getBody, getQuotedMsg } = require('../wa-utils');
const { backendLabel } = require('../registry');

function formatDur(sec) {
  if (sec < 60) return `${sec} dtk`;
  if (sec < 3600) return `${Math.round(sec / 60)} menit`;
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return `${h} jam ${m} menit`;
}

function formatClock(date) {
  return date.toTimeString().slice(0, 5);
}

function estimateRange(count, minSec, maxSec) {
  const delays = Math.max(0, count - 1);
  const minTotal = delays * minSec;
  const maxTotal = delays * maxSec;
  const now = Date.now();
  return {
    minTotal, maxTotal,
    minClock: formatClock(new Date(now + minTotal * 1000)),
    maxClock: formatClock(new Date(now + maxTotal * 1000))
  };
}

async function handleBroadcast({ sock, registry, msg, planStore, reply, config }) {
  const args = getBody(msg).replace('!broadcast', '').trim();
  const tag = parseTagArg(args);
  if (!tag) {
    await reply('Format: !broadcast !<tag> (reply pesan konten)');
    return;
  }
  const quoted = getQuotedMsg(msg);
  if (!quoted) {
    await reply('Reply pesan konten dengan perintah ini.');
    return;
  }
  const groups = await registry.getGroupsByTag(tag);
  if (!groups.length) {
    await reply(`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di ${backendLabel(config)}.`);
    return;
  }
  const plan = planStore.create({
    owner: msg.key.remoteJid,
    contentMessage: quoted,
    groups,
    tag
  });
  const cfg = config || { delay_min_sec: 30, delay_max_sec: 90 };
  const est = estimateRange(groups.length, cfg.delay_min_sec, cfg.delay_max_sec);
  const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
  const detail = `Delay antar grup: ${cfg.delay_min_sec}-${cfg.delay_max_sec} dtk acak.\nEstimasi selesai: ${formatDur(est.minTotal)}-${formatDur(est.maxTotal)} lagi (kira-kira pukul ${est.minClock}-${est.maxClock}).`;
  const sent = await reply(`Rencana broadcast tag "${tag}" — ${groups.length} grup:\n${list}\n\n${detail}\n\nReply !yes untuk kirim, !cancel untuk batal.`);
  planStore.setPlanMessageId(plan.id, sent.key.id);
}

module.exports = { handleBroadcast, formatDur, estimateRange };
