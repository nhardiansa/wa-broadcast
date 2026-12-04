const test = require('node:test');
const assert = require('node:assert');
const { SheetsContactsRegistry } = require('../src/registry/contacts-sheets');

function makeRegistry(overrides = {}) {
  return new SheetsContactsRegistry({
    webappUrl: 'https://script.google.com/macros/s/test/exec',
    secret: 's'.repeat(20),
    sheetName: 'Personal Broadcast Contacts',
    ...overrides
  });
}

function mockFetch(handler) {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    return handler(calls[calls.length - 1]);
  };
  return {
    calls,
    restore() { global.fetch = original; }
  };
}

function jsonResponse(obj) {
  return { json: async () => obj };
}

test('readContacts returns normalized raw rows', async () => {
  const m = mockFetch(() => jsonResponse({
    ok: true,
    rows: [{ contact_number: '081234567890', contact_name: 'Budi', row: 2 }]
  }));
  try {
    const res = await makeRegistry().readContacts();
    assert.strictEqual(res.missingSheet, false);
    assert.deepStrictEqual(res.rows, [{ raw_number: '081234567890', name: 'Budi', row: 2 }]);
    assert.strictEqual(m.calls[0].body.action, 'getContacts');
    assert.strictEqual(m.calls[0].body.secret, 's'.repeat(20));
    assert.strictEqual(m.calls[0].body.sheet, 'Personal Broadcast Contacts');
  } finally {
    m.restore();
  }
});

test('readContacts throws on ok:false', async () => {
  const m = mockFetch(() => jsonResponse({ ok: false, error: 'sheet not found' }));
  try {
    await assert.rejects(() => makeRegistry().readContacts(), /sheet not found/);
  } finally {
    m.restore();
  }
});

test('readContacts throws on invalid JSON', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ json: async () => { throw new SyntaxError('Unexpected token'); } });
  try {
    await assert.rejects(() => makeRegistry().readContacts(), /Unexpected token/);
  } finally {
    global.fetch = original;
  }
});

test('readContacts aborts after the timeout', async () => {
  const original = global.fetch;
  global.fetch = (url, opts) => new Promise((resolve, reject) => {
    opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  try {
    await assert.rejects(() => makeRegistry({ timeoutMs: 20 }).readContacts(), /aborted/);
  } finally {
    global.fetch = original;
  }
});

test('writeDelivery sends normalized numbers and returns missing', async () => {
  const m = mockFetch(() => jsonResponse({ ok: true, updated: 1, missing: ['6281299999999'] }));
  try {
    const res = await makeRegistry().writeDelivery([
      { number: '081234567890', status: '✅' },
      { number: '12ab', status: '❌' }
    ]);
    assert.deepStrictEqual(res, { updated: 1, missing: ['6281299999999'] });
    assert.strictEqual(m.calls[0].body.action, 'updateDelivery');
    assert.deepStrictEqual(m.calls[0].body.updates, [
      { number: '6281234567890', status_delivery: '✅' }
    ]);
  } finally {
    m.restore();
  }
});

test('clearDelivery sends an empty status', async () => {
  const m = mockFetch(() => jsonResponse({ ok: true, updated: 2, missing: [] }));
  try {
    const res = await makeRegistry().clearDelivery([{ number: '081234567890' }, { number: '6281234567891' }]);
    assert.deepStrictEqual(res, { updated: 2, missing: [] });
    assert.strictEqual(m.calls[0].body.action, 'clearDelivery');
    assert.deepStrictEqual(m.calls[0].body.updates, [
      { number: '6281234567890', status_delivery: '' },
      { number: '6281234567891', status_delivery: '' }
    ]);
  } finally {
    m.restore();
  }
});

test('writeDelivery throws on ok:false', async () => {
  const m = mockFetch(() => jsonResponse({ ok: false, error: 'sheet not found' }));
  try {
    await assert.rejects(() => makeRegistry().writeDelivery([{ number: '081234567890', status: '✅' }]), /sheet not found/);
  } finally {
    m.restore();
  }
});

test('writeDelivery skips entries whose number cannot be normalized', async () => {
  const m = mockFetch(() => jsonResponse({ ok: true, updated: 0, missing: [] }));
  try {
    await makeRegistry().writeDelivery([{ number: 'bukan nomor', status: '✅' }]);
    assert.deepStrictEqual(m.calls[0].body.updates, []);
  } finally {
    m.restore();
  }
});
