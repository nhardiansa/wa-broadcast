const HELP_TEXT = [
  'Daftar perintah WA Broadcast Bot:',
  '',
  '!sync — Tarik semua grup terbaru ke Excel',
  '!broadcast !<tag> — (reply pesan konten) Buat rencana broadcast ke grup ber-tag',
  '!yes — (reply pesan rencana) Konfirmasi & mulai kirim',
  '!cancel — (reply pesan rencana) Batalkan rencana',
  '!resume — Lanjutkan broadcast yang tertunda',
  '!abort — Batalkan broadcast yang tertunda',
  '!grouptags — Lihat daftar tag & jumlah grup per tag',
  '!help — Tampilkan bantuan ini'
].join('\n');

async function handleHelp({ msg }) {
  await msg.reply(HELP_TEXT);
}

async function handleGroupTags({ registry, msg }) {
  const tags = await registry.getAllTags();
  const keys = Object.keys(tags);
  if (!keys.length) {
    await msg.reply('Belum ada tag. Jalankan !sync lalu isi kolom tag di Excel.');
    return;
  }
  const lines = keys.map(k => `- ${k}: ${tags[k]} grup`).sort();
  await msg.reply('Tag aktif:\n' + lines.join('\n'));
}

module.exports = { handleHelp, handleGroupTags };
