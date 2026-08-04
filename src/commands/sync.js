const { sleep } = require('../broadcast/engine');

async function handleSync({ client, registry, msg }) {
  let chats;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      chats = await client.getChats();
      break;
    } catch (err) {
      if (attempt === 3) {
        await msg.reply(`Gagal mengambil daftar chat: ${err.message}. Coba lagi dalam beberapa detik.`);
        return;
      }
      await sleep(5000);
    }
  }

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
