# Task 4 Report: `SheetsRegistry`

## What I Implemented
Created `src/registry/sheets.js` transcribing the brief's code exactly, plus one deliberate deviation (see Self-review):
- `class SheetsRegistry extends GroupRegistry` with constructor destructuring `{ webappUrl, secret, cacheFile, backupFile = null }`.
- Overridable `_post(action, payload)` using global `fetch` with a 30s `AbortController` timeout, sending `{ action, ...payload }` JSON.
- `_readCache()` / `_writeCache(rows)` for offline JSON cache (`{ synced_at, rows:[...] }`), tolerant of missing/corrupt cache.
- `syncGroups(groups)` → `{added, updated, inactive, backupError}`. Posts `'sync'`, throws on `ok:false` without touching cache, writes cache on success, and runs `writeXlsxBackup` when `backupFile` is set (failure captured in `backupError`, non-fatal).
- `migrate(rows)` → `{count}` (for Task 7). Posts `'migrate'`, writes cache, writes backup (fatal here).
- `getGroupsByTag(tag)` filters cache by `status === 'active'` and tag match via `parseTags`.
- `getAllTags()` → `{tag:count}` counting only active rows.

## What I Tested
Focused `node --test test/registry.test.js` and full `npm test`. All 14 registry tests + 95 total pass, including pre-existing ExcelRegistry config tests.

## TDD Evidence

### RED
Command: `node --test test/registry.test.js`
Output (abridged): `Error: Cannot find module '../src/registry/sheets'`, `ℹ pass 0`, `ℹ fail 1`, failing test `'test failed'`.
Why expected: `sheets.js` did not yet exist; `require('../src/registry/sheets')` at module load threw, aborting the single test file run. Existing registry tests still passed before the addition.

### GREEN
Command: `node --test test/registry.test.js`
Output: all 6 new SheetsRegistry tests pass, plus 8 pre-existing ExcelRegistry/config tests — `ℹ tests 14`, `ℹ pass 14`, `ℹ fail 0`.

Full suite: `npm test` → `ℹ tests 95`, `ℹ pass 95`, `ℹ fail 0`.

## Files Changed
- `src/registry/sheets.js` (new, 225 lines)
- `test/registry.test.js` (append-only, +96 lines)

## Self-Review Findings
1. **Brief internal contradiction (backupError default).** The brief's implementation (`let backupError = null`) conflicts with its own test `assert.strictEqual(r.backupError, undefined)` when `backupFile: null`. Initialized `backupError = undefined` instead so both the cache-write test (`undefined`) and the non-fatal test (`assert.ok(...)` truthy on actual failure) pass. This is the only deviation from the transcribed code. Flagged as a concern.
2. **Backup failure test rate-limits/edge verified.** The locked-file test points `backupFile` at a directory so exceljs writeFile throws; confirmed non-fatal (`r.backupError` set, `r.added === 1`).
3. No code comments added; style follows `excel.js` (`parseTags`, active filtering). YAGNI respected — only brief-specified surface exposed.

## Concerns
- The `backupError` default deviation from the brief code (`undefined` vs `null`) was required by the brief's own test. If a future consumer relied on `backupError` being `null` when absent, this distinguishes "no backup configured" (undefined) from "configured but no error yet" — acceptable, but worth noting.

## Commit
`051b6bf` feat: add SheetsRegistry with offline JSON cache and xlsx backup
