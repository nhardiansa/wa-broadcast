const { parseTagArg } = require('./parser');

async function handleBroadcast({ client, registry, msg, planStore }) {
  const args = msg.body.replace('!broadcast', '').trim();
  const tag = parseTagArg(args);
  if (!tag) {
    await msg.reply('Format: !broadcast !<tag> (reply pesan konten)');
    return;
  }
  if (!msg.hasQuotedMsg) {
    await msg.reply('Reply pesan konten dengan perintah ini.');
    return;
  }
  const quoted = await msg.getQuotedMessage();
  const groups = await registry.getGroupsByTag(tag);
  if (!groups.length) {
    await msg.reply(`Tidak ada grup aktif ber-tag "${tag}". Jalankan !sync atau cek tag di Excel.`);
    return;
  }
  const plan = planStore.create({ owner: msg.from, contentMessage: quoted, groups, tag });
  const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
  const sent = await msg.reply(`Rencana broadcast tag "${tag}" — ${groups.length} grup:\n${list}\n\nReply !yes untuk kirim, !cancel untuk batal.`);
  planStore.setPlanMessageId(plan.id, sent.id._serialized);
}

module.exports = { handleBroadcast };
