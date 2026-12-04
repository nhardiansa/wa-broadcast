const { backendLabel } = require('../registry');

function buildHelp(config) {
  return [
    'Daftar perintah WA Broadcast Bot:',
    '',
    `!sync — Tarik semua grup terbaru ke ${backendLabel(config)}`,
    '!broadcast !<tag> — (reply pesan konten) Buat rencana broadcast ke grup ber-tag',
    '!bcp — (reply pesan konten, chat pribadi) Pratinjau broadcast ke daftar personal',
    '!yes — (reply pesan rencana) Konfirmasi & mulai kirim',
    '!cancel — (reply pesan rencana) Batalkan rencana',
    '!resume — Lanjutkan broadcast yang tertunda',
    '!abort — Batalkan broadcast yang tertunda',
    '!grouptags — Lihat daftar tag & jumlah grup per tag',
    '!migrate — Import tag lama dari Excel ke Google Sheets',
    '!help — Tampilkan bantuan ini'
  ].join('\n');
}

async function handleHelp({ reply, config }) {
  await reply(buildHelp(config));
}

async function handleGroupTags({ registry, reply, config }) {
  const tags = await registry.getAllTags();
  const keys = Object.keys(tags);
  if (!keys.length) {
    await reply(`Belum ada tag. Jalankan !sync lalu isi kolom tag di ${backendLabel(config)}.`);
    return;
  }
  const lines = keys.map(k => `- ${k}: ${tags[k]} grup`).sort();
  await reply('Tag aktif:\n' + lines.join('\n'));
}

module.exports = { handleHelp, handleGroupTags };
