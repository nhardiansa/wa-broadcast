var SHEET_NAME = 'Groups';
var HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];
var CONTACTS_SHEET_NAME = 'Personal Broadcast Contacts';
var CONTACT_NUMBER_HEADER = 'contact_number';
var CONTACT_NAME_HEADER = 'contact_name';
var CONTACT_STATUS_HEADER = 'status_delivery';

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return jsonResponse({ ok: false, error: 'bad json' }); }
  var secret = String(body.secret || '');
  var expected = PropertiesService.getScriptProperties().getProperty('SECRET') || '';
  if (!expected || secret !== expected) return jsonResponse({ ok: false, error: 'unauthorized' });

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var action = body.action || 'read';
  if (action === 'sync') return handleSync(ss, body);
  if (action === 'migrate') return handleMigrate(ss, body);
  if (action === 'getContacts') return handleGetContacts(ss, body);
  if (action === 'updateDelivery') return handleUpdateDelivery(ss, body);
  if (action === 'clearDelivery') return handleClearDelivery(ss, body);
  return handleRead(ss);
}

function getSheet_(ss) {
  var ws = ss.getSheetByName(SHEET_NAME);
  if (!ws) { ws = ss.insertSheet(SHEET_NAME); ws.appendRow(HEADERS); }
  return ws;
}

function readRows_(ss) {
  var ws = getSheet_(ss);
  var lastRow = ws.getLastRow();
  if (lastRow < 2) return [];
  var values = ws.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (!v[0]) continue;
    rows.push({
      group_id: String(v[0]),
      group_name: String(v[1] || ''),
      tag: String(v[2] || ''),
      status: String(v[3] || ''),
      member_count: Number(v[4]) || 0,
      last_synced: String(v[5] || '')
    });
  }
  return rows;
}

function writeRows_(ss, rows) {
  var ws = getSheet_(ss);
  var clearRows = Math.max(ws.getLastRow(), 1);
  ws.getRange(1, 1, clearRows, HEADERS.length).clearContent();
  ws.appendRow(HEADERS);
  var values = rows.map(function (r) {
    return [String(r.group_id), String(r.group_name || ''), String(r.tag || ''), String(r.status || ''), Number(r.member_count) || 0, String(r.last_synced || '')];
  });
  if (values.length) ws.getRange(2, 1, values.length, HEADERS.length).setValues(values);
}

function handleRead(ss) {
  return jsonResponse({ ok: true, rows: readRows_(ss) });
}

function handleSync(ss, body) {
  var groups = body.groups || [];
  var existing = readRows_(ss);
  var byId = {};
  for (var i = 0; i < existing.length; i++) byId[existing[i].group_id] = existing[i];
  var want = {};
  for (var g = 0; g < groups.length; g++) want[String(groups[g].id)] = groups[g];
  var now = new Date().toISOString();
  var added = 0, updated = 0, inactive = 0;
  var result = [];
  for (var id in byId) {
    var r = byId[id];
    if (want[id]) {
      var g2 = want[id];
      var nameChanged = r.group_name !== String(g2.name);
      r.group_name = String(g2.name);
      r.status = 'active';
      r.member_count = Number(g2.memberCount) || 0;
      r.last_synced = now;
      if (nameChanged) updated++;
    } else {
      if (r.status === 'active') inactive++;
      r.status = 'inactive';
      r.last_synced = now;
    }
    result.push(r);
  }
  for (var id2 in want) {
    if (byId[id2]) continue;
    var g3 = want[id2];
    result.push({ group_id: String(g3.id), group_name: String(g3.name), tag: '', status: 'active', member_count: Number(g3.memberCount) || 0, last_synced: now });
    added++;
  }
  writeRows_(ss, result);
  return jsonResponse({ ok: true, added: added, updated: updated, inactive: inactive, rows: result });
}

function handleMigrate(ss, body) {
  var rows = body.rows || [];
  var existing = readRows_(ss);
  var byId = {};
  for (var i = 0; i < existing.length; i++) byId[existing[i].group_id] = existing[i];
  var now = new Date().toISOString();
  for (var j = 0; j < rows.length; j++) {
    var r = rows[j];
    if (byId[r.group_id]) {
      var e = byId[r.group_id];
      if (r.tag) e.tag = String(r.tag);
      if (r.group_name) e.group_name = String(r.group_name);
      e.last_synced = now;
    } else {
      byId[r.group_id] = { group_id: String(r.group_id), group_name: String(r.group_name || ''), tag: String(r.tag || ''), status: String(r.status || 'active'), member_count: Number(r.member_count) || 0, last_synced: now };
    }
  }
  var result = [];
  for (var id in byId) result.push(byId[id]);
  writeRows_(ss, result);
  return jsonResponse({ ok: true, count: result.length, rows: result });
}

function contactsSheet_(ss, body) {
  var name = String((body && body.sheet) || CONTACTS_SHEET_NAME);
  return { name: name, ws: ss.getSheetByName(name) };
}

function contactsHeaderMap_(ws) {
  var map = {};
  var lastCol = ws.getLastColumn();
  if (lastCol < 1) return map;
  var header = ws.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = 0; i < header.length; i++) {
    var key = String(header[i] || '').trim();
    if (key) map[key] = i + 1;
  }
  return map;
}

function normalizeNumber_(raw) {
  var input = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!/^\+?[\d\s().-]+$/.test(input)) return null;
  if (input.charAt(0) === '+' && !/^\+62/.test(input)) return null;
  var digits = input.replace(/[^\d]/g, '');
  if (!digits) return null;
  var n = digits;
  if (n.indexOf('08') === 0) n = '62' + n.substring(1);
  else if (n.indexOf('620') === 0) n = '62' + n.substring(3);
  else if (n.charAt(0) === '8') n = '62' + n;
  if (!/^62\d{8,13}$/.test(n)) return null;
  return n;
}

function readContacts_(ws) {
  var cols = contactsHeaderMap_(ws);
  if (!cols[CONTACT_NUMBER_HEADER]) return { ok: false, error: CONTACT_NUMBER_HEADER + ' column not found' };
  var lastRow = ws.getLastRow();
  var rows = [];
  if (lastRow < 2) return { ok: true, rows: rows };
  var values = ws.getRange(2, 1, lastRow - 1, ws.getLastColumn()).getValues();
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    var raw = v[cols[CONTACT_NUMBER_HEADER] - 1];
    if (raw === null || raw === undefined || String(raw).trim() === '') continue;
    rows.push({
      contact_number: String(raw),
      contact_name: cols[CONTACT_NAME_HEADER] ? String(v[cols[CONTACT_NAME_HEADER] - 1] || '').trim() : '',
      row: i + 2
    });
  }
  return { ok: true, rows: rows };
}

function handleGetContacts(ss, body) {
  var found = contactsSheet_(ss, body);
  if (!found.ws) return jsonResponse({ ok: false, error: 'sheet not found' });
  return jsonResponse(readContacts_(found.ws));
}

function applyDelivery_(ws, updates) {
  var cols = contactsHeaderMap_(ws);
  if (!cols[CONTACT_NUMBER_HEADER]) return { ok: false, error: CONTACT_NUMBER_HEADER + ' column not found' };
  if (!cols[CONTACT_STATUS_HEADER]) return { ok: false, error: CONTACT_STATUS_HEADER + ' column not found' };

  var list = updates || [];
  var wanted = {};
  for (var u = 0; u < list.length; u++) {
    var n = normalizeNumber_(list[u].number);
    if (!n) continue;
    wanted[n] = String(list[u].status_delivery === undefined || list[u].status_delivery === null ? '' : list[u].status_delivery);
  }
  var wantedKeys = Object.keys(wanted);
  if (!wantedKeys.length) return { ok: true, updated: 0, missing: [] };

  var lastRow = ws.getLastRow();
  var lastCol = ws.getLastColumn();
  var updated = 0;
  var matched = {};
  if (lastRow >= 2) {
    var numbers = ws.getRange(2, cols[CONTACT_NUMBER_HEADER], lastRow - 1, 1).getValues();
    for (var i = 0; i < numbers.length; i++) {
      var norm = normalizeNumber_(numbers[i][0]);
      if (!norm || !(norm in wanted)) continue;
      ws.getRange(i + 2, cols[CONTACT_STATUS_HEADER]).setValue(wanted[norm]);
      updated++;
      matched[norm] = true;
    }
  }

  var missing = [];
  for (var k = 0; k < wantedKeys.length; k++) {
    if (!matched[wantedKeys[k]]) missing.push(wantedKeys[k]);
  }
  return { ok: true, updated: updated, missing: missing };
}

function handleUpdateDelivery(ss, body) {
  var found = contactsSheet_(ss, body);
  if (!found.ws) return jsonResponse({ ok: false, error: 'sheet not found' });
  return jsonResponse(applyDelivery_(found.ws, body.updates));
}

function handleClearDelivery(ss, body) {
  var found = contactsSheet_(ss, body);
  if (!found.ws) return jsonResponse({ ok: false, error: 'sheet not found' });
  var list = (body.updates || []).map(function (u) {
    return { number: u.number, status_delivery: '' };
  });
  return jsonResponse(applyDelivery_(found.ws, list));
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
