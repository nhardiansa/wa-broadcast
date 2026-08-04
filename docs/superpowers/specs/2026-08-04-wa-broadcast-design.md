# WA Broadcast Bot — Design Spec

- **Date**: 2026-08-04
- **Status**: Approved (pending implementation)
- **Author**: nabil (via brainstorming session)

---

## 1. Problem Statement

User needs to broadcast messages to multiple WhatsApp groups selectively. Each broadcast targets only groups relevant to a specific topic (e.g. an AI webinar goes only to AI-related groups, not all groups). The group roster changes over time — new groups joined, groups renamed, groups left. Manual copy-paste to each group is tedious and error-prone at scale (10-50 groups per broadcast).

The tool runs locally on the user's machine, using the user's own WhatsApp account via WhatsApp Web.

## 2. Goals

- Trigger broadcast by replying to a content message with a command from the user's own WhatsApp
- Select recipient groups by tag (category) stored in a spreadsheet
- Send text, image, or document content
- Send as new messages (not forwarded) to avoid "Forwarded" label and ban risk
- Auto-sync the group roster from WhatsApp to the spreadsheet (bot writes IDs/names; user tags)
- Persist broadcast queue so it can resume if the bot crashes/restarts mid-broadcast
- Report progress and final summary back to the user via WhatsApp
- Restrict control to the owner's number only

## 3. Non-Goals (for now)

- Cloud deployment / multi-user
- Google Sheets integration (planned for future migration; interface is pluggable)
- Scheduled/cron broadcasts
- Personalized per-group message templating (placeholders like `{group_name}`)
- Warm-up period, daily quota, adaptive throttling (current delay + send-as-new is deemed sufficient)
- Web dashboard UI

## 4. User Stories

1. **First setup**: User installs deps, fills `config.json`, runs bot, scans QR, runs `!sync` → Excel auto-created with all groups listed.
2. **Tagging**: User opens `data/groups.xlsx` in Excel, fills the `tag` column for each group (e.g. `ai,webinar`).
3. **Broadcast a webinar**: User sends a poster image with caption to their own inbox (or any chat), replies to that message with `!broadcast !ai`. Bot replies with the plan (15 groups listed). User replies `!yes`. Bot sends to each group with 30-90s random delays, reporting progress. Final summary: "13 sent, 2 failed".
4. **New group joined**: User joins a new WA group. Runs `!sync`. New group appears as a new row with empty `tag`. User fills the tag.
5. **Crash mid-broadcast**: Bot restarts. On startup it detects an incomplete broadcast (8/15 sent). It notifies the user. User replies `!resume` to continue or `!abort` to cancel.

## 5. Architecture Overview

Single Node.js process running the whatsapp-web.js client. Event-driven: the client listens for incoming messages, parses commands, and dispatches to handlers. Broadcasts run as an in-process async loop with state persisted to SQLite so a restart can resume.

```
+-------------------+     message event     +-------------------+
|  WhatsApp Client  | --------------------> |  Command Parser   |
| (whatsapp-web.js) | <-------------------- |  (reply-based)    |
+-------------------+   reply/progress       +---------+---------+
        |                                                  |
        | getChats() / sendMessage()                       v
        |                                          +---------------+
        |                                          |   Handlers    |
        |                                          | sync/broadcast|
        |                                          | confirm/help  |
        |                                          +-------+-------+
        |                                                  |
        |                  +-------------------------------+
        |                  v                               v
        |          +---------------+              +---------------+
        |          |   Registry    |              |  Broadcast    |
        |          |  (ExcelRegistry) |            |   Engine      |
        |          +-------+-------+              +-------+-------+
        |                  |                              |
        |          read/write .xlsx                       |
        |                                         +-------+-------+
        |                                         |   SQLite DB   |
        |                                         | (queue+history)|
        |                                         +---------------+
        |                                                 ^
        |  download media from replied message             |
        +-------------------------------------------------+
```

### Key components

- **WA Client** (`src/client.js`): whatsapp-web.js `Client` with `LocalAuth` strategy for persistent session. Emits `qr`, `ready`, `message`, `message_ack`, `disconnected`.
- **Auth** (`src/auth.js`): checks incoming message sender against `owner_number` in config. Non-owner messages are ignored.
- **Command Parser** (`src/commands/parser.js`): parses a replied message's body. Recognizes `!sync`, `!broadcast !<tag>`, `!yes`, `!cancel`, `!resume`, `!abort`, `!grouptags`, `!help`.
- **Handlers** (`src/commands/*.js`): one module per command group.
- **Registry** (`src/registry/`): pluggable group store. `ExcelRegistry` (exceljs) now; `SheetsRegistry` (googleapis) later. Exposes a common interface so handlers don't change when backend swaps.
- **Broadcast Engine** (`src/broadcast/engine.js`): orchestrates a broadcast job — creates DB records, downloads media once, loops groups with random delay, sends as new message, updates per-item status, emits progress replies.
- **Resume** (`src/broadcast/resume.js`): on startup, queries SQLite for incomplete jobs and notifies the owner.
- **Media** (`src/media.js`): downloads media from the replied-to message to a local cache so it can be re-uploaded per group.
- **DB** (`src/db/`): better-sqlite3 connection + schema.

## 6. Registry Interface (pluggable backend)

All handlers talk to the registry through this contract so the Excel → Sheets migration later only adds a new implementation and flips a config flag.

```js
// GroupRegistry interface
class GroupRegistry {
  // Upsert groups from WhatsApp into the store.
  // Preserves user-managed columns (tag). Updates bot-managed columns.
  // Returns summary: { added: number, updated: number, inactive: number }
  async syncGroups(groups) // groups: [{ id, name, memberCount }]

  // Returns active groups whose tag list contains `tag`.
  async getGroupsByTag(tag) // -> [{ id, name, tag, memberCount }]

  // Returns unique tags with counts of active groups per tag.
  async getAllTags() // -> { [tag: string]: number }
}
```

`src/registry/index.js` is a factory that reads `config.registry_backend` and returns the right implementation. Currently only `"excel"` is implemented; `"sheets"` is a stub for the future.

### Bot-managed vs user-managed columns

| Column | Managed by | Behavior on sync |
|---|---|---|
| group_id | Bot | Never changes (primary key for upsert match) |
| group_name | Bot | Updated if group was renamed |
| tag | **User** | Never overwritten by bot |
| status | Bot | `active` if still a member, `inactive` if no longer present |
| member_count | Bot | Updated each sync |
| last_synced | Bot | Timestamp of last sync |

## 7. Excel Schema

File: `data/groups.xlsx` (auto-created on first `!sync` if missing). Sheet name: `Groups`. Header row in row 1:

| group_id | group_name | tag | status | member_count | last_synced |
|---|---|---|---|---|---|
| 120363047934898765-1678887654@g.us | Komunitas AI Indonesia | ai,webinar | active | 142 | 2026-08-04 10:30 |
| 120363049928374651-1678998765@g.us | Tim Internal MyKisah | internal | active | 8 | 2026-08-04 10:30 |
| 120363098765432109-1678119876@g.us | Grup Lama Produk X | | inactive | 0 | 2026-07-15 09:12 |

### Tag format
- Multi-tag separated by commas: `ai,webinar`
- Case-insensitive (bot lowercases tags when filtering)
- Whitespace trimmed
- Empty tag is allowed (new/uncategorized groups)

### Sync upsert logic
1. Read all existing rows into memory, keyed by `group_id`.
2. For each WhatsApp group from `getChats()`:
   - If `group_id` exists: update `group_name`, `member_count`, `last_synced`, set `status=active`. Leave `tag` untouched.
   - If new: append a row with `tag` empty, `status=active`.
3. For each existing row whose `group_id` is NOT in the current WhatsApp group set: set `status=inactive`.
4. Write back the full sheet.

## 8. SQLite Schema

File: `data/broadcast.db`. Three tables.

### `broadcasts`
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| tag | TEXT | tag used for this broadcast |
| status | TEXT | `pending` / `in_progress` / `completed` / `aborted` |
| content_type | TEXT | `text` / `image` / `document` |
| content_text | TEXT | message text/caption (nullable) |
| media_cache_path | TEXT | path to downloaded media file (nullable) |
| media_mimetype | TEXT | nullable |
| media_filename | TEXT | original filename for documents (nullable) |
| total | INTEGER | total groups |
| sent | INTEGER | count sent successfully |
| failed | INTEGER | count failed |
| replied_message_id | TEXT | id of the replied-to content message (for re-download if needed) |
| created_at | TEXT ISO8601 | |
| completed_at | TEXT ISO8601 | nullable |

### `broadcast_items`
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| broadcast_id | INTEGER FK -> broadcasts.id | |
| group_id | TEXT | |
| group_name | TEXT | snapshot for reporting |
| status | TEXT | `pending` / `sent` / `failed` / `skipped` |
| sent_at | TEXT ISO8601 | nullable |
| error | TEXT | error message if failed (nullable) |

### `media_cache`
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| message_id | TEXT | the replied-to message id |
| file_path | TEXT | |
| mimetype | TEXT | |
| filename | TEXT | nullable |
| created_at | TEXT ISO8601 | |

## 9. Command Reference

All commands are sent as a reply to a message (except `!sync`, `!grouptags`, `!help` which can be standalone messages). Only the owner number is honored.

| Command | Form | Description |
|---|---|---|
| `!sync` | standalone | Pull all current groups from WhatsApp into the Excel registry. Replies with a summary. |
| `!broadcast !<tag>` | reply to content message | Start a broadcast of the replied message to all active groups tagged `<tag>`. Bot replies with the plan and asks for `!yes`. |
| `!yes` | reply to the plan message | Confirm and start sending. |
| `!cancel` | reply to the plan message | Cancel the planned broadcast. |
| `!resume` | standalone (after startup notification) | Continue an interrupted broadcast from where it stopped. |
| `!abort` | standalone | Abort the current/interrupted broadcast. Remaining items marked `skipped`. |
| `!grouptags` | standalone | Reply with a list of unique tags and the count of active groups per tag. |
| `!help` | standalone | Reply with the full command list and brief usage. |

### Command examples (what the user sees)

**Sync:**
```
> !sync
< Sync selesai: +3 grup baru, 2 di-rename, 1 jadi inactive. Total 24 grup aktif.
```

**Broadcast (reply to a poster image + caption):**
```
> !broadcast !ai
< Rencana broadcast tag "ai" — 15 grup:
  1. Komunitas AI Indonesia
  2. Webinar ML Pemula
  ... (15)
  Reply !yes untuk kirim, !cancel untuk batal.
> !yes
< [1/15] ✓ Komunitas AI Indonesia
< [2/15] ✓ Webinar ML Pemula
< ...
< Selesai: 13 terkirim, 2 gagal. (gagal: Grup X — "kicked", Grup Y — "timeout")
```

## 10. Broadcast Flow (detailed)

1. User sends a content message (text, image, or document) in any chat with their own account.
2. User replies to that message with `!broadcast !<tag>`.
3. **Broadcast handler**:
   a. Verify sender is owner.
   b. Verify the command was sent as a reply (has `quotedMsg`/`reply` context). If not, reply "Reply pesan konten dengan perintah ini."
   c. Fetch the replied message object.
   d. Call `registry.getGroupsByTag(tag)`. If empty, reply "Tidak ada grup aktif ber-tag '<tag>'. Jalankan !sync atau cek tag di Excel."
   e. Store a **pending broadcast plan** in memory (not yet in DB): the content message ref, the group list.
   f. Reply with the plan (numbered group names) and ask for `!yes` / `!cancel`.
4. User replies to the plan message with `!yes`.
5. **Confirm handler (`!yes`)**:
   a. Verify it's a reply to a plan message owned by this owner.
   b. Create a `broadcasts` row (`status=in_progress`) and `broadcast_items` rows (`status=pending`).
   c. Download media from the original content message once (if media) via `media.js`, store in `data/media/`, record in `media_cache`.
   d. Enter the send loop (engine):
      - For each item with `status=pending`:
        - If not the first send, wait `random(delay_min_sec, delay_max_sec)` seconds.
        - Send the message to `group_id` as a **new message** (text, or media + caption via `sendMessage` with `MessageMedia`). Not `forward()`.
        - On success: mark item `sent`, increment `broadcasts.sent`, reply `[n/total] ✓ Group Name`.
        - On failure: mark item `failed` with error, increment `broadcasts.failed`, reply `[n/total] ✗ Group Name — <error>`. Continue to next.
      - After loop: set `broadcasts.status=completed`, `completed_at=now`, reply final summary.
6. If user replies `!cancel` to the plan (before `!yes`): discard the in-memory plan, reply "Dibatalkan."

## 11. Resume Flow

On `client.on('ready')`:
1. Query `SELECT * FROM broadcasts WHERE status = 'in_progress'`.
2. For each: count remaining `pending` items. If > 0, reply to owner: "Ditemukan broadcast tertunda tag '<tag>' (sent/total). Reply !resume untuk lanjut, !abort untuk batal."
3. `!resume`: re-enter the send loop for `pending` items of that broadcast (same media cache, same delays). First send has no leading delay (it was already delayed by the prior session's last send).
4. `!abort`: set remaining items `skipped`, broadcast `aborted`, reply summary.

If multiple interrupted broadcasts exist (rare), resume the most recent first; queue the rest. (Edge case; implementation can notify about all and resume one at a time.)

## 12. Media Handling

- `MessageMedia.fromFilePath(path)` is used to re-send media as a new message.
- Download via `message.downloadMedia()` (returns base64 + mimetype) on the replied message, then write to `data/media/<broadcast_id>_<filename>` so it survives restarts.
- For text-only messages, no media download; `content_text` stored in DB.
- For documents, preserve original `filename` so recipients see the real file name.
- If media download fails before any send: abort the broadcast (don't create items as sent), reply "Gagal mengunduh media: <error>. Broadcast dibatalkan."

## 13. Error Handling

| Scenario | Behavior |
|---|---|
| Send to a group fails (kicked, network, group deleted) | Mark item `failed` + error, continue next group |
| Group no longer exists | Caught as send failure, marked `failed` |
| Excel file open in Excel during `!sync` write (lock) | Retry 3x with 2s delay; if still locked, reply "Tutup file groups.xlsx lalu jalankan !sync lagi." |
| Excel file missing | Auto-recreate file + header row, then proceed |
| Malformed tag in command | Tolerant parse: lowercase, trim, ignore empty segments |
| Media download fails | Abort broadcast before sending, reply error |
| Client disconnects mid-broadcast | On next startup, resume logic picks up pending items |
| Apps/registry unreachable (future Sheets) | Reply graceful error, no crash |
| Non-owner sends a command | Silently ignore (no reply) |
| Command sent without reply context (`!broadcast` not replying) | Reply "Reply pesan konten dengan perintah ini." |
| `!yes` without a pending plan | Reply "Tidak ada broadcast menunggu konfirmasi." |

## 14. Security & Ban Mitigation

- **Owner-only**: only `config.owner_number` can trigger commands; others ignored.
- **Send as new message** (not `forward()`): avoids the "Forwarded" label which is a spam signal.
- **Random delay 30-90s** between groups: human-like pacing, no burst pattern.
- **Design scale ~10-50 groups per broadcast**: no hard cap is enforced; the count is whatever the tag matches. 50 is the expected upper bound the design is tuned for (delay range, resume support). Larger broadcasts work but are not the target scenario.
- **Targets are groups the account belongs to**: not cold contacts, no stranger-骚扰 signal.
- **Session persisted via LocalAuth**: no repeated QR re-login spam.
- `!sync` is read-only (`getChats()`), no ban risk — equivalent to opening WhatsApp Web.

## 15. Configuration

File: `config.json` (gitignored). Template committed as `config.example.json`.

```json
{
  "owner_number": "62812xxxxx@c.us",
  "registry_backend": "excel",
  "groups_file": "data/groups.xlsx",
  "delay_min_sec": 30,
  "delay_max_sec": 90,
  "db_path": "data/broadcast.db",
  "media_dir": "data/media"
}
```

| Field | Description |
|---|---|
| owner_number | WhatsApp ID of the sole authorized user (your number, `@c.us` suffix) |
| registry_backend | `"excel"` now; `"sheets"` future |
| groups_file | Path to the Excel registry file |
| delay_min_sec / delay_max_sec | Random delay range between group sends |
| db_path | SQLite database path |
| media_dir | Where downloaded media is cached |

## 16. Folder Structure

```
wa-broadcast/
├── src/
│   ├── index.js              # entry: load config, init client, wire events, run resume check
│   ├── client.js             # WA client setup (LocalAuth, event wiring)
│   ├── auth.js               # isOwner(msg) check
│   ├── config.js             # load + validate config.json
│   ├── commands/
│   │   ├── parser.js         # parse command from replied/standalone message
│   │   ├── sync.js           # !sync handler
│   │   ├── broadcast.js      # !broadcast !<tag> handler (builds plan)
│   │   ├── confirm.js        # !yes / !cancel / !resume / !abort handlers
│   │   └── help.js           # !help, !grouptags
│   ├── registry/
│   │   ├── index.js          # factory: returns backend by config.registry_backend
│   │   ├── interface.js      # GroupRegistry contract (documented base class)
│   │   └── excel.js          # ExcelRegistry (exceljs)
│   ├── broadcast/
│   │   ├── engine.js         # create job, download media, send loop, progress
│   │   └── resume.js         # startup interrupted-job check + notify owner
│   ├── media.js              # downloadMedia(message) -> cached file path
│   └── db/
│       ├── index.js          # better-sqlite3 connection (singleton)
│       └── schema.js         # create tables if not exist
├── data/                     # groups.xlsx, broadcast.db, media/ (gitignored)
├── .wwebjs_auth/             # whatsapp-web.js session (gitignored)
├── config.json               # real config (gitignored)
├── config.example.json       # committed template
├── .gitignore
├── package.json
└── README.md                 # living doc: setup + interaction guide
```

### `.gitignore`
```
node_modules/
config.json
data/
.wwebjs_auth/
credentials/
```

## 17. Dependencies

| Package | Purpose |
|---|---|
| whatsapp-web.js | WhatsApp Web client (Puppeteer) |
| better-sqlite3 | Synchronous SQLite for queue + history |
| exceljs | Read/write the Excel registry |
| qrcode-terminal | Render QR in terminal for first login |

Node `type: commonjs` (already set in `package.json`).

## 18. README.md (living document)

`README.md` is a **living document** written from the user's perspective (not developer jargon). It must be updated whenever a change affects any of:

1. **Setup** — dependencies, `config.json`, first-run QR, Excel structure
2. **Command list** — added/removed/changed commands
3. **Interaction flow** — how the user triggers/confirms/resumes broadcasts
4. **Config structure** — added/removed fields
5. **Registry migration** — when the Excel → Sheets upgrade is built

### README outline
```
# WA Broadcast Bot
## Prasyarat
## Setup Awal (install, config.json, QR scan, first !sync)
## Menjalankan Bot (start command, QR behavior, safe stop)
## Berinteraksi dengan Bot
  ### Daftar Perintah Lengkap (table with examples)
  ### Alur Broadcast Lengkap (step by step)
  ### Mengelola Grup & Tag (!sync, fill tag in Excel, new/renamed/left groups)
  ### Resume Jika Bot Mati Tengah Broadcast
## Struktur File & Folder
## Troubleshooting (QR, Excel lock, send failures, session expired)
## Migrasi Excel -> Google Sheets (TODO — fill when built)
```

Every command entry includes a concrete input → output example showing what the user types and what the bot replies.

## 19. Future: Migration to Google Sheets

Out of scope now, but the design anticipates it:

1. Add `src/registry/sheets.js` implementing the same `GroupRegistry` interface using `googleapis` + a GCP service account.
2. Set `config.registry_backend: "sheets"` and add `spreadsheet_id` + `google_key_file` to config.
3. (Optional) Add a one-time `!migrate` command that reads the Excel file and writes rows to the Google Sheet.
4. Remove or keep `excel.js` as a fallback.

No handler or broadcast-engine code changes because they depend on the interface, not the implementation.

## 20. Open Items / Decisions Log

- **Spreadsheet backend**: Excel local now (exceljs); Sheets (googleapis) deferred. Interface pluggable.
- **Queue backend**: SQLite (better-sqlite3), chosen over JSON-file queue for transactional safety on resume.
- **Send method**: re-send as new message (not `forward()`), chosen to avoid "Forwarded" label and ban risk.
- **Ban mitigation**: random delay 30-90s + send-as-new + group targets deemed sufficient. Warm-up period / daily quota / adaptive throttle explicitly **not** added (user confirmed current design is safe enough).
- **Auth**: owner-only allowlist (single number) in config.
- **Content types**: text, image, document. No list/button templates (deprecated by WA).
