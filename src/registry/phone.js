const JID_SUFFIX = '@s.whatsapp.net';

function normalizeNumber(raw) {
  const input = String(raw ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(input)) return null;
  if (input.startsWith('+') && !/^\+62/.test(input)) return null;
  const digits = input.replace(/[^\d]/g, '');
  if (!digits) return null;
  let n = digits;
  if (n.startsWith('08')) n = '62' + n.slice(1);
  else if (n.startsWith('620')) n = '62' + n.slice(3);
  else if (n.startsWith('8')) n = '62' + n;
  if (!/^62\d{8,13}$/.test(n)) return null;
  return n;
}

function toJid(normalized) {
  return `${normalized}${JID_SUFFIX}`;
}

function fromJid(jid) {
  return normalizeNumber(String(jid ?? '').split('@')[0].split(':')[0]);
}

module.exports = { normalizeNumber, toJid, fromJid };
