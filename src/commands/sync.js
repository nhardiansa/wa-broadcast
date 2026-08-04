const { sleep } = require('../broadcast/engine');

async function handleSync({ sock, registry, msg, reply }) {
  let groupsMeta;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      groupsMeta = await sock.groupFetchAllParticipating();
      break;
    } catch (err) {
      if (attempt === 3) {
        await reply(`Gagal mengambil daftar grup: ${err.message}. Coba lagi.`);
        return;
      }
      await sleep(3000);
    }
  }

  const groups = Object.entries(groupsMeta || {}).map(([jid, meta]) => ({
    id: jid,
    name: meta.subject || jid,
    memberCount: (meta.participants && meta.participants.length) || 0
  }));

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await registry.syncGroups(groups);
      await reply(`Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groups.length} grup.`);
      return;
    } catch (err) {
      if (attempt === 3) {
        await reply(`Gagal sync ke Excel: ${err.message}. Pastikan file groups.xlsx tidak terbuka di Excel.`);
        return;
      }
      await sleep(2000);
    }
  }
}

module.exports = { handleSync };
