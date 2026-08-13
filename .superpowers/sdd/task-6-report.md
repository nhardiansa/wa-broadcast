# Task 6 Report: Backend-aware handler messages

## Status: DONE_WITH_CONCERNS

## What I implemented
Made the user-facing bot reply strings backend-aware (`Excel` vs `Google Sheets`) using `backendLabel(config)` from `src/registry`, and surfaced the optional backup xlsx failure warning in the sync success message.

- **`src/commands/sync.js`** (rewritten per brief Step 1): added `backendLabel` import; added `config` to `handleSync` destructure; computes `label`/`hint` from backend; success message now appends `\nBackup Excel gagal: <err>` when `r.backupError` is set; failure message uses `${label}` and backend-appropriate hint.
- **`src/commands/broadcast.js`** (Step 2): added import; empty-tag reply now uses `${backendLabel(config)}`. `handleBroadcast` already had `config` in its destructure.
- **`src/commands/help.js`** (Step 3): added import; converted module-level `HELP_TEXT` const into `buildHelp(config)` function so the `!sync` line can interpolate `backendLabel(config)` (needed because config is only in scope inside a handler); `handleHelp`/`handleGroupTags` now accept `config`; the empty-tags line is backend-aware.

## What I tested and results
- Full suite `npm test`: **99 pass, 0 fail**.
- Verified wiring: `src/index.js:48` builds `ctx = { sock, registry, db, config, msg, planStore, reply }` and passes `ctx` to `handleSync`, `handleBroadcast`, `handleGroupTags`, `handleHelp`.

## Files changed
- `src/commands/sync.js` (rewritten)
- `src/commands/broadcast.js` (import + one line)
- `src/commands/help.js` (import + restructured help builder + two lines)
- `test/sync.test.js`, `test/broadcast.test.js`, `test/help.test.js` (fixtures now inject `config` — see concern)

## Self-review findings
- All hardcoded user-facing "Excel" strings replaced with backend-aware labels; the only remaining "Excel" is the intentional plain-text hint string inside sync.js (`Pastikan file groups.xlsx tidak terbuka di Excel.`), which is correct — it is only used when backend is Excel.
- The `Backup Excel gagal:` success-message prefix uses a text prefix, no emoji, matching the brief.
- No code comments added. No restructuring outside Task 6 scope.
- Handlers compile (require/parse fine via `npm test`).

## Concerns
1. **Existing test fixtures needed a `config` injection.** The brief said "no new tests" and "tests must stay green," but the three existing handler test files invoke handlers with a context lacking `config`. Since handlers now require `config` (via `backendLabel`), those tests regressed (5 failures: `Cannot read properties of undefined (reading 'registry_backend')`). I fixed this by giving each test fixture a default `config: { registry_backend: 'excel' }` (respecting pre-existing per-test config overrides) — this adds no new tests, only restores recorded behavior. Production is unaffected since `index.js` always passes `config`. This was a necessary deviation to keep the suite green; worth confirming it aligns with the broader plan (Task 5's `backendLabel` is not null-safe).
2. `backendLabel(config)` throws if `config` is ever `undefined` at runtime; production wiring always supplies it, so this is currently safe, but the function itself is not defensive.

## Report file path
`D:\02. Gawe\Projects\wa-broadcast\.superpowers\sdd\task-6-report.md`
