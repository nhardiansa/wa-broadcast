const { sleep } = require('../broadcast/engine');

async function handleSync({ client, registry, msg }) {
  const chats = await client.getChats();
  const groups = chats
    .filter(c => c.isGroup)
    .map(c => ({ id: c.id._serialized, name: c.name, memberCount: c.participantCount }));

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await registry.syncGroups(groups);
      await msg.reply(`Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groups.length} grup.`);
      return;
    } catch (err) {
      if (attempt === 3) {
        await msg.reply(`Gagal sync ke Excel: ${err.message}. Pastikan file groups.xlsx tidak terbuka di Excel.`);
        return;
      }
      await sleep(2000);
    }
  }
}

module.exports = { handleSync };
