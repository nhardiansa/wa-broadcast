const { sleep } = require('../broadcast/engine');
const { backendLabel } = require('../registry');

async function handleSync({ sock, registry, msg, reply, config }) {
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

  const label = backendLabel(config);
  const hint = label === 'Excel'
    ? 'Pastikan file groups.xlsx tidak terbuka di Excel.'
    : 'Cek URL webhook, secret, dan koneksi internet.';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await registry.syncGroups(groups);
      let text = `Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groups.length} grup.`;
      if (r.backupError) {
        text += `\nBackup Excel gagal: ${r.backupError}`;
      }
      await reply(text);
      return;
    } catch (err) {
      if (attempt === 3) {
        await reply(`Gagal sync ke ${label}: ${err.message}. ${hint}`);
        return;
      }
      await sleep(2000);
    }
  }
}

module.exports = { handleSync };
