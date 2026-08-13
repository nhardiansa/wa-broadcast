## Task 3: Apps Script Web App source

**Files:**
- Create: `src/registry/sheets-appsscript.gs`

**Interfaces:**
- Produces: reference Apps Script implementing a single `doPost` with `action` routes `sync`, `read`, `migrate`, plus a secret gate. Posted JSON bodies match what `SheetsRegistry` sends (Task 4): sync `{secret, groups:[{id,name,memberCount}]}`, read `{secret}`, migrate `{secret, rows:[{group_id,group_name,tag,status,member_count}]}`. Returns `{ok, ...}` objects. Not executed by `npm test`; user pastes into Script Editor and sets Script Property `SECRET`.

- [ ] **Step 1: Write `src/registry/sheets-appsscript.gs`**

```js
var SHEET_NAME = 'Groups';
var HEADERS = ['group_id', 'group_name', 'tag', 'status', 'member_count', 'last_synced'];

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
  ws.clearContents();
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

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
```

- [ ] **Step 2: Sanity-check syntax (no node execution)**

Run: `node --check src/registry/sheets-appsscript.gs` does NOT apply (`.gs`).
Instead verify the file exists and is valid-ish:
Run: `Get-Content src/registry/sheets-appsscript.gs | Measure-Object -Line`
Expected: file exists with > 0 lines (no automated test — it is a reference artifact deployed by the user).

- [ ] **Step 3: Commit**

```bash
git add src/registry/sheets-appsscript.gs
git commit -m "feat: add Apps Script web app source for sheets registry"
```

---

