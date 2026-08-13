# Task 2 Report: `writeXlsxBackup` helper

## What I implemented
Created `src/registry/xlsx-backup.js` per the brief verbatim. Exports `writeXlsxBackup(filePath, rows)` (async), plus constants `SHEET_NAME = 'Groups'` and `HEADERS`. It:
- Creates parent dirs recursively, writes a fresh workbook with a single `Groups` sheet (header row 1), appends one row per input, defaulting missing group_name/tag/status to `''`, member_count to `0`, and last_synced to now.
- Flat-overwrite semantics: always builds a new workbook from scratch (never reads existing), so any prior content is replaced.
- Writes via `wb.xlsx.writeFile` — rejects on write failure (e.g. locked file), satisfying the "throws on write failure" contract.

## What I tested and results
- `node --test test/xlsx-backup.test.js`: 2 pass, 0 fail (focused).
- `npm test`: full suite 89 pass, 0 fail.

## TDD Evidence
### RED
Command: `npm test -- test/xlsx-backup.test.js`
Output (excerpt):
```
Error: Cannot find module '../src/registry/xlsx-backup'
Require stack:
- D:\02. Gawe\Projects\wa-broadcast\test\xlsx-backup.test.js
  code: 'MODULE_NOT_FOUND'
✖ test\xlsx-backup.test.js
  'test failed'
```
Why expected: test requires `../src/registry/xlsx-backup`, which did not exist yet (implementation not created). Failure is exactly the predicted `Cannot find module`.

### GREEN
Command: `node --test test/xlsx-backup.test.js`
Output:
```
✔ writeXlsxBackup creates file with header and rows (67.3214ms)
✔ writeXlsxBackup overwrites existing file flat (read-only semantics) (24.3021ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
```
Why: implemented `src/registry/xlsx-backup.js` exactly per the brief, exporting the required module symbols.

## Files changed
- Created: `src/registry/xlsx-backup.js`
- Created: `test/xlsx-backup.test.js`

## Self-review findings
- Completeness: both brief steps implemented verbatim; interface (rows shape → xlsx) matches. No scope creep.
- Discipline (YAGNI): only what the brief requires; no extra exports or helpers.
- Testing: tests verify header row, data row placement, and flat-overwrite behavior (file replaced, `actualRowCount` = 3). Output pristine.
- Style: matches existing `exceljs` usage in `src/registry/excel.js`; no comments, no emojis.
- Full suite green before commit.

## Concerns
- `member_count || 0` coerces falsy values (including `'0'`? no — `'0'` is truthy; but `0` and `''` → 0). This is intentional per the brief; correct for the backup use case.
- Long-term: `writeXlsxBackup` duplicates the SHEET_NAME/HEADERS constants already in `excel.js`. Acceptable split for now (Task 4/7 will consume the helper); flagging as a possible later dedup opportunity, out of Task 2 scope.
