const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { handleBcp } = require('../src/commands/bcp');
const { handleHelp } = require('../src/commands/help');
const { handleYes } = require('../src/commands/confirm');
const { PlanStore } = require('../src/commands/plans');
const snapshot = require('../src/registry/contacts-snapshot');

const OWNER = '628111@c.us';
const BOT = '628555@s.whatsapp.net';
const OWNER_JID = '628111@s.whatsapp.net';

function tmpCache() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bcp-')), 'contacts-cache.json');
}

function writeSnapshot(cacheFile, rows, extra = {}) {
  return snapshot.write(cacheFile, { rows, ...extra });
}

function makeMsg({ jid = OWNER_JID, quoted = { id: 'q1', message: { conversation: 'Halo semua' } } } = {}) {
  return {
    key: { remoteJid: jid },
    message: {
      extendedTextMessage: {
        text: '!bcp',
        contextInfo: quoted
          ? { quotedMessage: quoted.message, stanzaId: quoted.id }
          : {}
      }
    }
  };
}

function ctxFor(msg, { cacheFile, planStore, sock, config, failAt } = {}) {
  const replies = [];
  let seq = 0;
  const reply = async (text) => {
    seq++;
    if (failAt && seq === failAt) throw new Error('koneksi putus');
    replies.push(text);
    return { key: { id: 'preview_' + seq } };
  };
  return {
    sock: sock || { user: { id: '628555:2@s.whatsapp.net' } },
    msg,
    reply,
    replies,
    planStore: planStore || new PlanStore(),
    config: config || {
      owner_number: OWNER,
      contacts_cache_file: cacheFile || tmpCache(),
      contacts_sheet_name: 'Personal Broadcast Contacts',
      delay_min_sec: 10,
      delay_max_sec: 20
    }
  };
}

const TWO_ROWS = [
  { number: '6281234567890', jid: '6281234567890@s.whatsapp.net', name: 'Budi' },
  { number: '628123456791', jid: '628123456791@s.whatsapp.net', name: '' }
];

test('handleBcp rejects group chat', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS);
  const ctx = ctxFor(makeMsg({ jid: '123@g.us' }), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('hanya bisa dipakai dari chat pribadi'));
  assert.strictEqual(ctx.planStore._plans.size, 0);
});

test('handleBcp rejects DM with a non-owner number', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS);
  const ctx = ctxFor(makeMsg({ jid: '629999@s.whatsapp.net' }), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('chat pribadi'));
  assert.strictEqual(ctx.planStore._plans.size, 0);
});

test('handleBcp accepts owner DM', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS);
  const ctx = ctxFor(makeMsg({ jid: OWNER_JID }), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('Rencana broadcast personal — 2 penerima'));
  assert.strictEqual(ctx.planStore._plans.size, 1);
});

test('handleBcp accepts self-chat by number and by lid', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS);

  const byNumber = ctxFor(makeMsg({ jid: BOT }), { cacheFile });
  await handleBcp(byNumber);
  assert.ok(byNumber.replies[0].includes('Rencana broadcast personal'));

  const byLid = ctxFor(makeMsg({ jid: '777@lid' }), {
    cacheFile,
    sock: { user: { id: '628555:2@s.whatsapp.net', lid: '777:2@lid' } }
  });
  await handleBcp(byLid);
  assert.ok(byLid.replies[0].includes('Rencana broadcast personal'));
});

test('handleBcp requires a quoted content message', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS);
  const ctx = ctxFor(makeMsg({ quoted: null }), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('Reply pesan konten'));
  assert.strictEqual(ctx.planStore._plans.size, 0);
});

test('handleBcp rejects when snapshot is missing', async () => {
  const ctx = ctxFor(makeMsg(), { cacheFile: tmpCache() });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('Belum ada daftar personal'));
});

test('handleBcp rejects stale snapshot', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS, { stale: true });
  const ctx = ctxFor(makeMsg(), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('kedaluwarsa'));
});

test('handleBcp rejects empty snapshot', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, []);
  const ctx = ctxFor(makeMsg(), { cacheFile });
  await handleBcp(ctx);
  assert.ok(ctx.replies[0].includes('Daftar personal kosong'));
});

test('handleBcp shows skip counts and unnamed recipients', async () => {
  const cacheFile = tmpCache();
  writeSnapshot(cacheFile, TWO_ROWS, {
    stats: { total: 4, valid: 2, duplicates: 2, invalid: 1 }
  });
  const ctx = ctxFor(makeMsg(), { cacheFile });
  await handleBcp(ctx);
  const text = ctx.replies[0];
  assert.ok(text.includes('Dilewati: 2 duplikat, 1 nomor tidak valid'));
  assert.ok(text.includes('1. Budi — 6281234567890'));
  assert.ok(text.includes('2. 628123456791'));
  assert.ok(text.includes('Perkiraan waktu: 10 dtk-20 dtk'));
});

test('handleBcp splits a long list and makes the last part confirmable', async () => {
  const cacheFile = tmpCache();
  const rows = Array.from({ length: 150 }, (_, i) => ({
    number: `62812345${String(1000 + i)}`,
    jid: `62812345${String(1000 + i)}@s.whatsapp.net`,
    name: `Penerima ${i + 1}`
  }));
  writeSnapshot(cacheFile, rows);
  const ctx = ctxFor(makeMsg(), { cacheFile });
  await handleBcp(ctx);

  assert.ok(ctx.replies.length > 1, 'expected multiple preview parts');
  const plan = [...ctx.planStore._plans.values()][0];
  assert.strictEqual(plan.status, 'pending');
  assert.strictEqual(plan.previewMessageIds.length, ctx.replies.length);
  assert.strictEqual(plan.planMessageId, `preview_${ctx.replies.length}`);

  ctx.replies.forEach((text, idx) => {
    assert.ok(text.includes(`bagian ${idx + 1}/${ctx.replies.length}`));
    assert.ok(text.length <= 4096, 'part exceeds WhatsApp text limit');
  });

  const all = ctx.replies.join('\n');
  for (const row of rows) {
    assert.strictEqual(all.split(row.number).length - 1, 1, `${row.number} should appear once`);
  }
  assert.ok(!ctx.replies[0].includes('Reply !yes'), 'footer belongs to the last part only');
  assert.ok(ctx.replies[ctx.replies.length - 1].includes('Reply !yes untuk kirim'));

  assert.strictEqual(ctx.planStore.getByPlanMessageId('preview_1'), null);
  assert.strictEqual(ctx.planStore.findByPreviewMessageId('preview_1'), plan);
});

test('handleBcp cancels the plan when a preview part fails', async () => {
  const cacheFile = tmpCache();
  const rows = Array.from({ length: 150 }, (_, i) => ({
    number: `62812345${String(2000 + i)}`,
    jid: `62812345${String(2000 + i)}@s.whatsapp.net`,
    name: `Penerima ${i + 1}`
  }));
  writeSnapshot(cacheFile, rows);
  const ctx = ctxFor(makeMsg(), { cacheFile, failAt: 2 });
  await handleBcp(ctx);

  const plan = [...ctx.planStore._plans.values()][0];
  assert.strictEqual(plan.status, 'cancelled');
  assert.strictEqual(plan.planMessageId, null);
  assert.strictEqual(plan.previewMessageIds.length, 1);
  assert.ok(ctx.replies[ctx.replies.length - 1].includes('Gagal mengirim pratinjau'));
  assert.ok(ctx.replies[ctx.replies.length - 1].includes('Ulangi !bcp'));
});

test('!yes on a non-last preview part points to the last part', async () => {
  const cacheFile = tmpCache();
  const rows = Array.from({ length: 150 }, (_, i) => ({
    number: `62812345${String(3000 + i)}`,
    jid: `62812345${String(3000 + i)}@s.whatsapp.net`,
    name: `Penerima ${i + 1}`
  }));
  writeSnapshot(cacheFile, rows);
  const ctx = ctxFor(makeMsg(), { cacheFile });
  await handleBcp(ctx);

  const replies = [];
  await handleYes({
    msg: makeMsg({ quoted: { id: 'preview_1', message: { conversation: 'x' } } }),
    planStore: ctx.planStore,
    reply: async (t) => replies.push(t)
  });
  assert.ok(replies[0].includes('pratinjau terakhir'));
});

test('handleHelp lists !bcp', async () => {
  const replies = [];
  await handleHelp({ reply: async (t) => replies.push(t), config: { registry_backend: 'excel' } });
  assert.ok(replies[0].includes('!bcp'));
});
