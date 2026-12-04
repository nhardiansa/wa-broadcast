const { sleep } = require('../broadcast/engine');
const { backendLabel } = require('../registry');
const { normalizeNumber, toJid } = require('../registry/phone');
const snapshot = require('../registry/contacts-snapshot');

async function syncContacts({ contactsRegistry, cacheFile, sheetName, now = new Date().toISOString() }) {
  const read = await contactsRegistry.readContacts();
  if (read.missingSheet) {
    throw new Error(`tab "${sheetName}" belum ada`);
  }

  const rawRows = read.rows || [];
  const rows = [];
  const invalid = [];
  const byNumber = new Map();
  let duplicates = 0;

  for (const raw of rawRows) {
    const value = raw.raw_number;
    const normalized = normalizeNumber(value);
    if (!normalized) {
      invalid.push({ row: raw.row, value: String(value ?? ''), reason: 'Format nomor tidak valid' });
      continue;
    }
    const existing = byNumber.get(normalized);
    if (existing) {
      duplicates++;
      if (!existing.name && raw.name) existing.name = raw.name;
      continue;
    }
    const entry = { number: normalized, jid: toJid(normalized), name: raw.name || '' };
    byNumber.set(normalized, entry);
    rows.push(entry);
  }

  const stats = { total: rawRows.length, valid: rows.length, duplicates, invalid: invalid.length };
  const previous = snapshot.read(cacheFile);
  const saved = snapshot.write(cacheFile, { rows, invalid, stats, stale: false, syncedAt: now });
  const revisionChanged = previous ? previous.revision !== saved.revision : true;

  return { rows, invalid, stats, revision: saved.revision, revisionChanged, syncedAt: now };
}

async function runGroupStage({ sock, registry, config, sleepFn = sleep }) {
  let groupsMeta;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      groupsMeta = await sock.groupFetchAllParticipating();
      break;
    } catch (err) {
      if (attempt === 3) {
        return { ok: false, error: `Gagal mengambil daftar grup: ${err.message}. Coba lagi.` };
      }
      await sleepFn(3000);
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
      const result = await registry.syncGroups(groups);
      return { ok: true, result, total: groups.length };
    } catch (err) {
      if (attempt === 3) {
        return { ok: false, error: `Gagal sync ke ${label}: ${err.message}. ${hint}` };
      }
      await sleepFn(2000);
    }
  }
  return { ok: false, error: `Gagal sync ke ${label}.` };
}

function groupLine(stage) {
  if (!stage.ok) return stage.error;
  const r = stage.result;
  const total = stage.total === undefined ? '' : ` (total ${stage.total} grup)`;
  let text = `Sync grup selesai: +${r.added} baru, ${r.updated} diperbarui, ${r.inactive} inactive${total}.`;
  if (r.backupError) text += `\nBackup Excel gagal: ${r.backupError}`;
  return text;
}

function contactLine(result) {
  const s = result.stats;
  return `Personal: ${s.valid} dimuat, ${s.duplicates} duplikat, ${s.invalid} nomor tidak valid.`;
}

async function handleSync({ sock, registry, msg, reply, config, contactsRegistry, planStore, sleepFn }) {
  const groupStage = await runGroupStage({ sock, registry, config, sleepFn });

  if (!contactsRegistry) {
    if (!groupStage.ok) {
      await reply(groupStage.error);
      return;
    }
    const r = groupStage.result;
    let text = `Sync selesai: +${r.added} grup baru, ${r.updated} di-update, ${r.inactive} jadi inactive. Total ${groupStage.total} grup.`;
    if (r.backupError) text += `\nBackup Excel gagal: ${r.backupError}`;
    await reply(text);
    return;
  }

  const sheetName = config.contacts_sheet_name || 'Personal Broadcast Contacts';
  const cacheFile = config.contacts_cache_file || 'data/contacts-cache.json';

  let personal;
  try {
    personal = await syncContacts({ contactsRegistry, cacheFile, sheetName });
  } catch (err) {
    snapshot.markStale(cacheFile);
    const lines = [groupLine(groupStage)];
    lines.push(`Sync personal gagal: ${err.message}. Perbaiki lalu jalankan !sync lagi; !bcp dinonaktifkan sampai berhasil.`);
    await reply(lines.join('\n'));
    return;
  }

  if (personal.revisionChanged && planStore) {
    planStore.invalidateByType('contact', 'Daftar personal berubah setelah sync.');
  }

  const lines = [groupLine(groupStage), contactLine(personal)];
  if (personal.invalid.length > 0) {
    const shown = personal.invalid.slice(0, 5).map(i => `baris ${i.row}: ${i.value}`).join(', ');
    const more = personal.invalid.length > 5 ? `, dan ${personal.invalid.length - 5} lainnya` : '';
    lines.push(`Nomor tidak valid: ${shown}${more}. Perbaiki di tab personal.`);
  }
  await reply(lines.join('\n'));
}

module.exports = { handleSync, syncContacts };
