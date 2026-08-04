const { parseTagArg } = require('./parser');
const { getBody, getQuotedMsg } = require('../wa-utils');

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
    await reply(`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di Excel.`);
    return;
  }
  const plan = planStore.create({
    owner: msg.key.remoteJid,
    contentMessage: quoted,
    groups,
    tag
  });
  const cfg = config || { delay_min_sec: 30, delay_max_sec: 90 };
  const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
  const sent = await reply(`Rencana broadcast tag "${tag}" — ${groups.length} grup:\n${list}\n\nDelay antar grup: ${cfg.delay_min_sec}-${cfg.delay_max_sec} dtk acak.\n\nReply !yes untuk kirim, !cancel untuk batal.`);
  planStore.setPlanMessageId(plan.id, sent.key.id);
}

module.exports = { handleBroadcast };
