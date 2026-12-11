# YSheetStore progress

Tracks TEC-3278 (P2 YSheetStore) and its sub-issues. **Update this file in every commit that touches YSheetStore work** (see "How to update" at the bottom).

- **Last updated:** 2026-12-04 (PR 491 findings: CON-03 and STR-11 decided as intended, XLSX number formats fixed)
- **Branch:** `nk/ysheetstore` (draft PR fileverse/fileverse-dsheets#476)
- **Branch head when written:** `2106729`
- **Context doc (read first in a new session):** [ysheetstore-context.md](ysheetstore-context.md)
- **Manual QA doc (one section per ticket, update with each ticket):** [ysheetstore-manual-qa.md](ysheetstore-manual-qa.md)
- **Spec:** Linear TEC-3278 (October design; where it disagrees with the code, trust the code)
- **Handoff doc:** claude.ai artifact `B5jENmULXJ2U7J3jp7G7Si` (progress, 14 decisions, known limits, QA plan tab)

Status key: `[x]` done, `[~]` in progress, `[ ]` not started, `[?]` done by someone else but not verified by me.

## Build order (spec section 10)

| # | Milestone | Status |
| -- | -- | -- |
| 1 | Format gate | `[x]` shipped in the Stabilize release (`src/editor/utils/format-gate.ts` is on `main`) |
| 2 | Store core, no UI | `[x]` `src/sheet-store/` |
| 3 | Binding and engine changes behind the `sheetStore` prop, self-check, demo | `[~]` built and pushed; PR #476 is a draft; QA pass not done |
| 4 | Apps adopt the store (TEC-3427) | `[ ]` |
| 5 | Migrate v1 sheets on open, delete old seams | `[ ]` (`migrateV1` exists but is not wired in; ~135 `hooks.updateCellYdoc` calls remain) |
| 6 | Move the store to a worker | `[ ]` |
| 7 | Clear v1 data after the window | `[ ]` |

## Branch facts

- 32 commits on `main` (`12e66d6`), pushed to `origin/nk/ysheetstore`. `main` includes the TEC-3426 fixes below. On `ecd7195` (2026-12-03): 1,885 tests passed, 1 skipped; typecheck clean; build passed.
- Tests: `npx vitest run --dir src` gave 1,885 passed, 1 skipped (203 files) with the first-tab rename fix (2026-12-03); typecheck clean. ESLint: the three new files are clean, and each changed file has the same number of findings before and after. `npm run build` passed with that change; `process.env.NODE_ENV` is left in `dist/index-*.js` for the host.
- Typecheck (`npx tsc --noEmit -p tsconfig.json`): clean; ESLint clean on `src/content*` (2026-12-02). `selection.ts` and `paste-internals.ts` have lint errors that are the same in number before and after slice 2 task 5 (36 and 51).
- Manual QA plan: run by Maitra (results not recorded here).

## Tasks

### Before PR #476 leaves draft

| Ticket | Task | Priority | Status |
| -- | -- | -- | -- |
| TEC-3415 | Two-tab QA pass from the handoff's QA plan; time a 104,000-cell sheet | High | `[~]` run by Maitra; failures filed or fixed and timings in the handoff doc still to confirm |
| TEC-3416 | Crypto unit: a single-cell reference to a crypto cell carries the unit (`=C1*2` shows "18.00 ETH"), in both evaluators | High | `[x]` committed `712602c`: `cryptoUnitOfCell()` in `formula-common.ts`, both evaluators pass the unit, the parser sets it on a cell reference; 9 new tests and 1 changed expectation in `formula-worker-agreement.test.ts`; manual QA section written and run once in the demo; after the PR #476 review the rule was tightened (`formula-parser/helper/crypto-unit.ts`): exact `<number> ETH/SOL/BTC` detection, unit only on amount formulas, none for mixed units or ratios, single-cell names included; not yet committed |
| TEC-3417 | Catch `binding.load()` rejection in `use-sheet-store.ts`, report via `onSheetStoreEvent` | High | `[x]` committed `5792f06`: new `load-failed` event (error name only), `loadSheetBinding()` in `use-sheet-store.ts`, 5 new tests in `use-sheet-store.test.ts` |
| TEC-3418 | Rebuild the background formula job from the cells it still had to compute (`takePendingJob` in `recalculate.ts`) | High | `[x]` committed `f720418`: `recalculate()` with `pending` rebuilds a job (`startRebuiltJob`) when 15 or more cells remain; 6 new tests and 1 changed expectation in `regression-pass.test.ts`, 9 existing job tests now flush repairs before reading the store; manual QA section written, smoke run once in the demo |

### Before milestone 4 (changes the stored format)

| Ticket | Task | Priority | Status |
| -- | -- | -- | -- |
| TEC-3419 | Revert range-end repair (`repairDeletedEnds`, `deletedGap`, `next` on deleted marks); hidden ranges, undo restores | Medium | `[x]` committed `c4ce4e7`: removed `repairDeletedEnds`, `endScope`, `deletedGap`, `nextSurvivor`, `deletedEnds`, `next` on `DeletedMark`, and the `keys`/`ids` filters on `updateTabRanges`/`updateNames` (only the repair used them); `restoreLost` kept (independent). Binding: dropped the `cleanup` name recalculation in `binding.ts`. `range-end-repair.test.ts` replaced by `hidden-end-ranges.test.ts` (38 tests: stays as written on both stores and after reopen, no writes after settle, undo of the delete shows it again); `fix-wave-names.test.ts` name case rewritten to the hidden behaviour; manual QA section written, not run by hand |
| TEC-3420 | Short tab IDs and short root key in store mode | Medium | `[~]` short tab IDs committed `be4fe9e`; per-tab types named `t/<tab>/<name>` with no root, committed `f77eacc`. Bytes per cell, 4,000 cells (`layout-size.test.ts`): uuid tab under a 43-character root 125.5 to 81.4; short tab, same root 102.4 to 58.4; short tab under `sheet` 64.4 to 58.4. Design approved by Maitra, not yet by Nadeem. One store write adding a 104,000-cell tab (import commands, throwaway test, `be4fe9e` against the change, 2026-12-02): 12.44 MB to 7.86 MB (11.86 to 7.50 MiB), 119.6 to 75.6 B/cell. The UI copy path and the size on the wire to the collaboration server were not measured |

### Engine bugs (TEC-3426): High and Medium merged to `main`; Low not decided

High, merged: `[x]` false `#CIRC!` after sort or drag-move (#477); `[x]` undo and redo crash on a cell a collaborator cleared (#478); `[x]` cross-sheet range skips a cell (#479); `[x]` pending background formula job after a row insert or delete (#480); `[x]` edit lands on the wrong tab (#481). `[ ]` fast typing loses edits (parked, see "Known bugs yet to fix").

Two follow-up branches on origin are not in `main` (compared file by file, 2026-12-03; PR state not checked): `maitra/tec-3426-job-other-moves` (pending formula job on other cell moves) and `maitra/tec-3426-shift-calc-chain` (calc chain entries on cell shift).

Medium, merged: `[x]` empty one-cell name gives `null` (#483); `[x]` repointed name refreshes its formulas (#484); `[x]` tabs swap after a delete (#485); `[x]` cross-tab dropdown refuses input (#486); `[x]` header right-click inserts too many rows (#487); `[x]` conditional-format dialog edits the wrong rule (#488). Long formula chains were skipped (TEC-3425).

Low: `[ ]` editor stays open after Enter; `[ ]` xlsx conditional fills dropped; `[ ]` odd formula error state; `[ ]` Stabilize low items.

### Other

| Ticket | Task | Priority | Status |
| -- | -- | -- | -- |
| TEC-3425 | Long formula chains: per-pass cycle memo (store path), non-recursive cycle check (main thread) | Medium | `[ ]` after the High engine bugs |
| TEC-3427 | Milestone 4: apps adopt the store; six host notes (see handoff) | Medium | `[ ]` |
| TEC-3421 | Network formulas store nothing until the value lands | Medium | `[ ]` before release |
| TEC-3422 | Open a default sheet when IndexedDB fails, report via `onIndexedDbError` | Medium | `[ ]` before release |
| TEC-3423 | Widen the self-check to layout, merges, ranges, names, tab order; measure on 104k cells | Medium | `[ ]` before release |
| TEC-3424 | Viewers skip live-query refresh in store mode | Low | `[ ]` before release |

## Done so far (demo and editor fixes by Nadeem, 2026-11-30)

- `[?]` `1b897c2` demo: collaboration stays on in store mode; invite links keep `store=1`; saved collab settings restore only for their sheet.
- `[?]` `0531996` editor: a store-mode sheet renders when collaboration is on (the v1 array wait is skipped in store mode).
- `[?]` `738bea2` demo: connect to the collaboration server on open (`livePresence: true`).

Why: opening the sheet in a second (incognito) window stayed on a grey loading page. A plain `?store=1&sheet=...` address still does not work across browser profiles, because sync without collaboration is a `BroadcastChannel`. Use the invite link.

## Observations (not ticketed)

- [Inference, from reading the code] Two crypto ranges in one formula can disagree between evaluators: the main thread's range handler overwrites the parser's unit even with an empty one, while the worker only sets it when non-empty. Not changed by TEC-3416.
- A name pointing at a single crypto cell (`callVariable`) still returns no unit on the main thread; TEC-3416 covers cell references only.

## TEC-3418 behaviour notes

- A job's worth is 15 or more remaining formulas (the engine's own `FORMULA_ASYNC_EVAL_THRESHOLD`); fewer are still computed at once. The rebuilt job lists the remaining cells on their current rows, then anything the dependency pass computed early (it read the job's cells before they were fresh), in the pass's order. Those early values are dropped, not shown or stored.
- Results of a rebuilt job reach the store through the normal repair write (a random 200 to 800 ms delay), not at once as the old path did. Tests that read the store straight after a job now call `flushRepairs()`.
- Not measured: the freeze before and after on a real 2,000-formula chain (the ticket's 0.5 s figure). No before/after timing was taken, so the speed-up is unverified.

## TEC-3420 short layout (decided 2026-12-02, replaces "left to the host")

- Per-tab types are `t/<tab>/<name>`; workbook types, `meta` included, stay `<dsheetId>/<name>`, so the format gate and hosts are unchanged. Design: [2026-12-02-ysheetstore-short-layout-design.md](superpowers/specs/2026-12-02-ysheetstore-short-layout-design.md).
- Relies on one sheet per Yjs doc. dsheets.new checked by search only, ddocs.new by reading on 2026-12-01; neither app run.
- v2 sheets written with the old names (demo, development) open with empty tabs.
- Waiting for Nadeem: the departure from the TEC-3278 naming, and whether the deferred-items list names `layout.ts` or `v1/`.

## Store bugs from the end-to-end run (PR 491; fixed 2026-12-04)

- **STR-05, a sort of some columns kept rewritten formulas.** The engine remapped every formula on the sorted tab. v1 saves only the sorted cells, so the rewrite was gone after a reload; the store saved it. With row IDs kept, only formulas inside the sorted cells are remapped (`sort.ts`). The same rule now applies to v1 (decided by Maitra 2026-12-04). v1 also needed a second change: the sort moved the calc chain entries of formulas beside the sorted columns, so they were not recalculated; only entries in the sorted columns move now. Test: `sort-outside-formulas.test.ts`. The e2e STR-05 prop-off leg differs from `main` and is listed as intended. One existing expectation in `sort-move.test.ts` pinned the old result (`=SUM(A1:A4)` read as `=SUM(A3:A2)`) and was changed.
- **TAB-01, a new tab was not shown.** v1 switches to an added tab where it saves it; store mode skips that. `activateAddedTab` runs on `afterAddSheet` in store mode (covers copying a tab too).
- **TAB-02, `'2026'!A1` lost its quotes.** The store had its own quoting rule. It now uses the engine's, moved to `sheet-store/formula/tab-name.ts` so the content entry does not import the engine.

Single-window reruns (2026-12-04): STR-05, TAB-01 and TAB-02 store-on pass. Their two-window legs have not been rerun, so those rows stay in `e2e/EXPECTED.md`.

## EDIT-05, formulas over a crypto cell (2026-12-04, uncommitted)

- **`NaN ETH` for a text result:** `formulaOutput` put the unit after any number or text. It now does so only for a number or text that reads as one (`formula-common.ts`; 4 tests in `formula-worker-agreement.test.ts`). The same happened with a crypto range before TEC-3416.
- **End to end (2026-12-04):** before, EDIT-05 prop-off was REGRESSION with `NaN ETH` in E3 and E4; after, EXPECTED (only E1 and E2 differ from `main`), and store-on passes.
- **Kept as text (decided by Maitra 2026-12-04):** `=C1*2` and `=C1` are stored as text (`"9.00 ETH"`, format `@`), as a crypto `SUM` already is; `main` stores numbers. Later formulas read the amount; the cell and exports hold text.

## CON-03, edits beside a sorted range follow their row (decided 2026-12-04)

- **Seen:** two windows offline; A sorts A1:A5 while B types `99` into A2 and `note` into C2. After both reconnect, `99` is in A3, `note` in C3 and C2 is empty.
- **Cause:** nothing sat beside A1:A5 on A's side, so the engine sorted whole rows (`sortsWholeRows` in `sort.ts`) and the store got one reorder of row IDs. B's edits are stored on the row ID, so they moved with the row.
- **Intended (decided by Maitra 2026-12-04).** The alternative, reordering row IDs only when the selection covers every column, would keep `note` in C2 but make the edit inside the range last-writer-wins per cell: in a local two-engine test one sorted value was lost.
- **Change:** no product code. `sort-move.test.ts` pins the behaviour (it fails with the row reorder switched off), and the e2e CON-03 check now wants it. The two-window leg, run once on 2026-12-04 at `5d1029d` (branch build, store on, no retry), passes: self-check events in both windows, no failing events. It was FAIL before, with the earlier check. Its row is removed from `e2e/EXPECTED.md`.
- **Tests (2026-12-04, `nk/ysheetstore-e2e`, committed there as `bb6d302` and `5d1029d`):** `npx vitest run --dir src` 1,900 passed, 1 skipped; typecheck clean; e2e unit 109 passed, typecheck and ESLint clean.

## STR-11, a formula moved by a cell shift (decided 2026-12-04)

- **Seen:** two windows, store on: after inserting and deleting cells with shifts, D1 (`=B3`, shifted there from E1) shows `0`; with the store off it shows `b3`.
- **Cause:** a cell shift moves cells without rewriting formula references or recalculating (`cell-shift.ts`), so D1 keeps `b3` while B3 is empty. In store mode a collaborator recalculates what it receives, gets `0`, and its result write replaces the old one. `0` is the value of the formula shown. One window shows `b3` in both modes, also after a reload in store mode (local two-engine test).
- **Intended (decided by Maitra 2026-12-04).** Not taken: recalculating after a shift in store mode, or rewriting references on a shift in both modes.
- **Change:** no product code. `move-cells.test.ts` pins the behaviour, and STR-11 has an `intended` entry for D1 on the two-window leg. The two-window leg, run once on 2026-12-04 at `1e989c7` (no retry), is EXPECTED: only D1 differs from the store-off split, self-check events in both store windows, no failing events. `e2e/EXPECTED.md` row updated.
- **Still wrong, in both modes:** shifting cells leaves formula references pointing at the old positions and their results stale until something recalculates them.
- **Tests (2026-12-04, `nk/ysheetstore-e2e`, committed there as `824678e` and `1e989c7`):** `npx vitest run --dir src` 1,901 passed, 1 skipped; typecheck clean; e2e unit 111 passed, typecheck and ESLint clean. STR-11 one-window legs (`e2e/results/2026-12-04-str11-single`, build `15891bb` dirty): prop-off PASS, store-on PASS, known-bad ORACLE OK.

## FILE-01, XLSX export dropped number formats (fixed 2026-12-04, uncommitted)

- **Seen:** in tabs added by importing an xlsx, the store's XLSX export had no number formats (Data!B4 `#,##0.00`, Calc!A2 `0.00%`).
- **Cause:** the XLSX/ODS builder (`xlsx-build.ts`) wrote number formats only from `sheet.celldata`; its pass over `sheet.data` copied styles and formulas only. A mounted store sheet has `data` only, so every number format was lost, typed ones too. v1 kept them on tabs that still held `celldata` (imported tabs) and also dropped a typed one (FILE-04).
- **Fix (both modes, decided by Maitra 2026-12-04):** the pass over `sheet.data` writes `ct.fa`, other than `General`, as the number format. Tests in `xlsx-build.test.ts` and `store-export.test.ts`, both failing before.
- **Differs from `main`:** exports keep formats typed on such tabs; FILE-04 prop-off has an `intended` entry for Sheet1!C2.
- **Unit tests:** `npx vitest run --dir src` 1,903 passed, 1 skipped; typecheck clean; e2e unit 114 passed, typecheck and ESLint clean.
- **End to end (2026-12-04, `66449f1` with this change):** FILE-01 store-on before: FAIL with two format lines and two formula-as-text lines; after: FAIL with the two text lines only. FILE-04 prop-off: REGRESSION on the C2 format, EXPECTED with the entry; known-bad ORACLE OK. Every store-on leg was rerun; apart from EDIT-07, verdicts match `e2e/EXPECTED.md`. EDIT-07 store-on failed in its paste steps three times (`e2e/EXPECTED.md`, "Seen unstable"); [Inference] unrelated, as the export code does not run in those steps; not checked on a build without the change.
- **Still wrong:** v1 writes the formula results of imported tabs as text in the export. [Inference] The headless v2 export (`xlsx-export-content.ts`) does the same, since it builds from `celldata`; not run.

## XLSX and ODS export of crypto cells (fixed after the PR #476 review, uncommitted)

- **Cause:** a converted cell keeps the fiat amount in `v` and shows the crypto amount in `m`; the builder wrote `v` under the `"ETH"` number format.
- **Fix:** `xlsx-crypto-cells.ts` writes the amount the cell shows, as a number with the crypto format; a stored value that only rounds to the shown amount is kept. Crypto formula results are numbers now, not text. Tests in `xlsx-crypto-cells.test.ts`, failing before.
- **Not changed:** CSV export still writes the stored fiat value.

## FILE-01 and FILE-02, two-window self-check mismatches (fixed 2026-12-04, uncommitted)

- **Symptom:** after an xlsx import in two store windows, both windows' self-checks found cells that differed from the store.
- **Cell:** `Calc!A1` (`=Data!B4*2`), in both windows and both import modes. Shown: `ct {t: "str", fa: "General"}`. Stored: `ct {t: "str"}`.
- **Cause:** the XLSX import stores a formula without a number format. An evaluation outside a recorded edit (a collaborator's batch, a recalculation) gives it `ct.fa = "General"`. `sameContent` ignored only `ct.t`, so the self-check redrew the cell, the recalculation filled the format again, and the next check counted it again.
- **Fix:** `engine-cell.ts`: for formulas, a missing or empty `ct.fa` compares equal to `General`. Any other format still counts. `sameContent` is also what decides whether a recorded edit changed a formula's content, so an edit whose only change to a formula is that filled format no longer rewrites it. Tests in `engine-cell.test.ts` and `import-edges.test.ts`, both failing before.
- **Local two-window runs (2026-12-04):** demo dev server, two pages of one browser context synced over the demo's BroadcastChannel (no collaboration server), a temporary script using the e2e helpers, FILE-01 and FILE-02 import modes. Before: `self-check-mismatch` events 11 in A and 2 in B (insert), 8 and 2 (replace). After: none, with completed self-checks in both windows and both modes, all with 0 cells.
- **One-window e2e legs (`e2e/results/2026-12-04-file-selfcheck-after`, build `2501e57` dirty):** FILE-01 to FILE-06: 9 PASS, 1 EXPECTED (FILE-04 prop-off), 2 FAIL (FILE-01 and FILE-03 store-on, the v1 export findings in `e2e/EXPECTED.md`). The known-bad scenario was not part of this run.
- **Tests (2026-12-04, `nk/ysheetstore-e2e`):** `npx vitest run --dir src` 1,905 passed, 1 skipped; typecheck clean.
- **Not done:** the two-window e2e legs on the collaboration server; `e2e/EXPECTED.md` row unchanged until they run.

## Known bugs yet to fix

Found, investigated, not fixed. Each entry says what is known and what is missing.

### Fast typing loses edits (TEC-3426, High; parked 2026-12-01)

- **What a user sees (ticket):** a keystroke's edit can be lost when React re-runs a state update.
- **Where:** `onKeyDown` and the window shortcut handler in `src/sheet-engine/react/components/Workbook/index.tsx` run `handleGlobalKeyDown` (`core/events/keyboard.ts`) inside a `setContext` updater. That handler reads and writes the live cell editor: type-over seeds `cellInput.textContent` (~1467-1515), Enter commit reads `innerText` through `updateCell` (`core/modules/cell.ts` ~1330), and `moveToEnd` places the caret.
- **Mechanism (from the ticket, not reproduced):** React can run an updater again (rebase of queued updates, StrictMode). A repeat run writes the first key's text over what was typed since, so later keystrokes vanish.
- **Tried and dropped:** wrapping the editor in a Proxy so only the first run touches it. `moveToEnd` and `selectAllChildren` need a real DOM node and throw on a Proxy. No code kept; branch `maitra/tec-3426-fast-typing-loses-edits` is empty.
- **Options:** (1) guard the type-over seeding and caret placement by key-event identity, small, needs a two-window fast-typing check; (2) move the live DOM reads and writes out of the updater so the recipe gets plain data, proper but larger (Enter commit, type-over and helpers).
- **Missing:** a real-browser repro that shows a lost keystroke, and a choice between the options.

### Two seeds of a new sheet: what is still lost from changes made before the merge (slice 3 task 3; found 2026-12-03, not decided)

Added by the slice 3 self-review (2026-12-03, throwaway test on two docs, removed afterwards):

- **A rename of the first tab could be lost (fixed 2026-12-03, uncommitted).** Each seed wrote the name `Sheet1` for tab `tfirst`, and that write competed with the other device's rename: the name went back to `Sheet1` when the renaming device had the lower client ID. Slice 3 task 3 brought this in. Fix: the seed stores no name; the store reports `Sheet1` for tab `tfirst` while none is stored, also in the change batch when a rename is undone. Tests in `editor/utils/init-store-sheet.test.ts` (both device orders, undo in the store and in a bound engine). Checked in the demo: new sheet shows `Sheet1`; rename, undo, redo and reload keep the expected name. A sheet seeded by an earlier build of this branch still stores `Sheet1` and keeps the old behaviour; an earlier build shows a newly seeded tab as `tfirst`. Two devices that both rename still end with one of the two names.
- **Deleting the seed tab hides the other device's cells.** One device added a tab and deleted `tfirst`, the other typed into `tfirst`; after the merge only the added tab was listed. [Inference] An import that replaces the sheet deletes `tfirst` the same way.

Two devices create the same new v2 sheet and change it before they meet. Rows and columns they inserted stay in place (tested). On the device whose seed Yjs orders second (the higher client ID in the tests), seen in a throwaway store test:

- a move or sort of seeded rows is undone;
- a row inserted after a row that the same device then deleted ends up last;
- once clean-up has moved an inserted row, that device's undo of the insert leaves the row there.

Until a writable store has seen the merged doc, readers of it (a read-only viewer, headless export of merged bytes) show such rows at the bottom; this is from reading the code, and the read-only store case is tested only for writing nothing. The second and third points apply to the migration re-placement too as far as I read it; not tested there.

### A formula with no stored result can open blank, in v1 and v2 alike (looked into 2026-12-03; not decided)

An earlier note here said v1 evaluates such formulas on open and v2 does not. That was wrong: the rich fixture's `=A1*10` refers to A1, the cell selected on open. Neither mode has a step that evaluates formulas with no stored result when a sheet opens. The only pass seen in the demo is the font-ready redraw in `Workbook/index.tsx`, which calls `jfrefreshgrid` on the current selection (A1), so it runs formulas that refer to that cell. Seen with a probe sheet (`=A1*10`, `=5*2`, `=A3+1`, `=D2+1`, no results): both a v1 and a v2 import showed only `=A1*10` computed; with that redraw switched off (temporary edit, reverted) all four were blank in both. [Inference] The v2 blank seen on some first loads is that redraw running before the store's data is drawn. [Unverified] Files saved by Excel normally carry a result for each formula; files written by other tools may not.

### Demo: new sheets in store mode show the previous sheet's cells (seen in slice 3 task 7; fixed 2026-12-03, uncommitted)

`demo/src/App.tsx` names the local database per browser tab (`localStoreId` = `tab-<id>`), so every sheet opened in that tab lands in one Yjs doc. Per-tab v2 types are `t/<tab>/<name>` with no sheet ID, and the new-sheet seed always uses tab `tfirst` (task 3), so those sheets share their cells. Read from the demo's database: three sheet roots and one set of `t/tfirst/*` types. The layout needs one sheet per doc, so this is the demo breaking that rule. [Inference] A host that keeps one local store per sheet is not affected. Fix: the demo's `localStoreId` is now `tab-<id>-<dsheetId>`. Checked in the demo: a second new sheet opened empty in the same browser tab and the first kept its cell. No unit test: the demo has none and Vitest runs `src` only. Before slice 4, confirm that dsheets.new and ddocs.new keep one local store per sheet. [Unverified]

## Slice 3 self-review (2026-12-03)

Read the production diff `9496757..0a22f76`. By the author of the slice, so weaker than a fresh review.

- Found: the lost rename (fixed since) and the hidden cells above.
- Checked on reading the code, no defect found: keys split on `_` hold row and column positions, not the `s_<n>` seed IDs; a v2 sheet's workbook mounts after its binding exists, so URL imports see it.
- Small, from reading the code, not tested: a locked sheet's legacy `onChange` still builds its data from the v1 array, which on a migrated sheet is the old content (already so before slice 3); the skeleton's debug reason text reads as v1 in store and locked mode; `buildV2Content` drops the store's warnings.

## Known limits (accepted, from the handoff)

A formula moved by a cell shift keeps its old result until a collaborator recalculates it (STR-11); a concurrent edit beside a sorted range moves with its row when the sorter's side held nothing beside the range (CON-03); rule order drag races; piled-up format entries; overlapping merges; inline picture data URLs; range stretching over a moved row; hiding the last two tabs at once; stale dependent result after a double-run edit; worker-path `#CIRC!` on first pass; host events (`onChange` not fired for results-only writes, a throwing `onSheetStoreEvent` can stop the queue); 10,000-row engine limit.

## TEC-3427 milestone 4 (spec A)

Going ahead with the current specs (decided by Maitra, 2026-12-02), taking the recommendations in spec A section 0.

| Slice | Status |
| -- | -- |
| 1. `./content`, task 1: `inspectDsheetContent` | `[x]` committed `d4b9c2d`. `computeHasContent` moved to `content/has-content.ts`. Beyond the plan: content with per-tab types and no v2 root is `invalid`, never empty or v1 |
| 1. task 2: `mergeDsheetUpdates` | `[x]` committed `254cbc4`. Changes that miss their base are `invalid` in both merge and inspect (decided by Maitra 2026-12-02) |
| 1. task 3: `moveDsheetToRoot` | `[x]` committed `b841f0a`. A v2 move first runs the order clean-up on its private copy (`settleOrders` in `store.ts`), so a sheet migrated on two devices keeps inserted rows and columns in place (decided by Maitra 2026-12-02) |
| 1. task 4: package export, build boundary, sizes, timing | `[x]` committed `14b5e3d`. Numbers below. Self-review of slice 1 found `moveDsheetToRoot` throwing on damaged merge entries; it now returns `invalid` |
| 2. `./content-read` and headless export | `[~]` plan: `superpowers/plans/2026-12-02-ysheetstore-m4-content-read.md` (5 tasks). Task 1 (v1 read) committed `cfb6367`, task 2 (v2 read) `fef31ba`, task 3 (builder split) `a508b87`, task 4 (`exportContentToXLSXBytes`, `exportContentToXLSX` from the main entry) `dd53466`. Task 5 (package export, plain-Node import, sizes, bench) built, uncommitted. On the rich fixture a migrated sheet exports the same as its v1 source, and v1 bytes the same as the ddocs.new adapter. Seen while testing: a border on an empty cell is not in the exported XLSX. Slice review was a self-review only; it found that `exportContentToXLSX` gives no "Filters are not supported in Export" warning, which ddocs.new shows today through its adapter and `handleExportToXLSX` (from reading both; settle in the host work) |
| 3. Mode follows format, seed IDs, import paths, snapshot flush | `[~]` (built; review and hand QA open) plan approved 2026-12-03: `superpowers/plans/2026-12-03-ysheetstore-m4-mode-follows-format.md` (7 tasks). Task 1 (mode helpers) committed `ce07903`. Task 2 (the editor runs the mode the stored format needs; the `sheetStore` prop only picks the format of new sheets) committed `73a8589`. Task 3 (fixed seed IDs, so two seeds of a new sheet merge into one tab) committed `eabe6f6`. Added beyond the plan (decided by Maitra 2026-12-03): the seed records its own writes in meta (`seededBy:<client>`), clean-up places rows and columns inserted next to the losing copy, and a writable store runs that on a twice-seeded sheet when it is created. See "Known bugs yet to fix" for what is left. Task 4 (CSV, XLSX and ODS import into a mounted v2 editor through its handle; an import that cannot write rejects, and the editor shows `Import failed`) committed `59ced47`. Task 5 (`importSpreadsheetFile` takes `format: 2` and returns a new v2 sheet; the adding of imported sheets moved from the binding into `planImport`) committed `24f4e2d`. Task 6 committed `57fc26a`: `getContentSnapshot()` flushes the binding first; a throwing `onSheetStoreEvent` is caught in the binding; the legacy `onChange` of a v2 sheet passes empty data and warns once outside production; doc comments in `types.ts`. Beyond the plan: removed a mistyped `define` in `vite.config.ts` (`process:env.NODE_ENV`, there since the first commit), which made any file reading `process.env.NODE_ENV` fail to transform. Task 7 (tests for CSV and JSON export of a v2 sheet; both passed with no exporter change) committed `0a22f76`. All 7 tasks built; the slice has had a self-review (below) and no independent review. One difference from the v1 import on the rich fixture: an empty merged cell keeps no default font in the v2 export. See "Known bugs yet to fix" for formulas with no stored result (v1 and v2) |
| 4 to 6 (spec A section 15) | `[ ]` |

### Slice 1 numbers (2026-12-02)

Build output of `npm run build` (not whitespace-minified), bytes / gzip -9:

| File | Before (`b841f0a`) | After |
| -- | -- | -- |
| `content.js` plus its two chunks (`has-content`, `content-fingerprint`) | no such entry | 53,421 / 16,131 |
| main `index` chunk | 3,493,817 / 1,098,015 | 3,449,300 / 1,085,304 (shared code moved into the two chunks) |
| `persistence.js` plus the chunks it imports | 9,883 / 3,676 | 10,253 / 4,008 |

`inspectDsheetContent` on 104,000 cells (`docs/perf/bench/content-bench.ts`, Node, median of 5, two runs), against `toJSON` of every array root, the reading half of the ddocs.new check:

| Format | Bytes | `inspectDsheetContent` | `toJSON` of array roots |
| -- | -- | -- | -- |
| v1 | 5.20 MB | 215 to 219 ms | 216 to 220 ms |
| v2 | 4.92 MB | 165 to 166 ms | 157 to 158 ms (reads only the order arrays, so it does not answer the question for v2) |

dsheets.new's current check is a length test and is not comparable work. Spec A section 13 also asks for headless XLSX export numbers; that belongs to slice 2.

### Slice 2 numbers (2026-12-02)

Build output of `npm run build` (not whitespace-minified). Each figure is the entry plus every dist chunk it imports, bytes / gzip -9 per file:

| Entry | Before (`dd53466`) | After |
| -- | -- | -- |
| `content-read.js` | no such entry | 1,433,214 / 304,995 |
| `content.js` | 53,734 / 16,506 | 53,957 / 16,920 |
| `persistence.js` | 10,253 / 4,008 | 10,348 / 4,192 |
| `index.es.js` (static imports only) | 4,693,782 / 1,335,496 | 4,694,817 / 1,339,029 |
| main `index` chunk alone | 3,449,825 / 1,085,395 | 3,243,314 / 1,027,303 (code moved into chunks shared with `content-read`) |

`content-read` is large because its chunks are shared with the main entry and carry what the main entry uses from the same modules. Measured with a throwaway vite build, not minified, with yjs, lodash, immer, dayjs and formulajs external:

| Measure | Bytes / gzip -9 |
| -- | -- |
| `src/content-read.ts` built alone | 605,515 / 133,316 |
| `dist/content-read.js` bundled again, as a host bundler would | 840,923 / 168,592 |

Spec A section 5 measured a stand-in at 476.2 kB / 128.5 kB with a method not repeated here, so those figures are not directly comparable. A host that loads the dist files with no bundler (Node) loads all 1.43 MB.

Plain Node import: `content-read`, `content`, `persistence`, `constants` and `formula` import with no `window` or `document`. The first `content-read` build did not: a named import from `lodash` in `selection.ts` and `paste-internals.ts` reached a shared chunk. Both now use the default export, and `content/entry-graph.test.ts` refuses any named `lodash` import under `src`.

Headless XLSX export of 104,000 cells (`docs/perf/bench/content-export-bench.ts`, Apple M2, 16 GB, Node 20.19.0, under vite-node). Time is the median of five exports after a first one; peak memory is the peak resident size of the process after its first export; both are medians over seven processes. About 750 to 780 MB of the peak is already used before the export starts:

| Case | Time | Peak RSS [lowest to highest] | File |
| -- | -- | -- | -- |
| today (ddocs.new adapter and `exportToXLSXBytes`), v1 | 1,161 ms | 900 MB [850 to 912] | 0.64 MB |
| `exportContentToXLSXBytes`, v1 | 1,202 ms | 885 MB [859 to 899] | 0.64 MB |
| `exportContentToXLSXBytes`, v2 | 1,414 ms | 984 MB [947 to 1,000] | 0.64 MB |

The three files held the same cells. On v1 the new export is level with today's. On v2 it took about 250 ms longer and peaked about 85 MB higher than today's v1 export. Two earlier runs with three processes gave the same times within 60 ms; their memory medians varied more (v1 new export 882 and 1,063 MB).

## Next things to do

0. Rerun the FILE-01/FILE-02 two-window legs (the self-check mismatch is fixed locally). Rerun the two-window legs of STR-05, TAB-01 and TAB-02, then update `e2e/EXPECTED.md`.
1. Commit the first-tab rename fix, then slice 4 (spec sections 8, 9, 11: host changes). Decide whether formulas with no stored result need work (not specific to v2). Decide whether the remaining pre-merge cases under "Known bugs yet to fix" need work. Check by hand what task 2 did not: a format arriving over collaboration, data blocks, and a locked (format above 2) sheet.
2. Check a 104,000-cell tab copy from the UI over the collaboration server: only the store write has been measured.
3. Record the QA results and take PR #476 out of draft.
4. Port the randomized two-client test into the repo and re-run it (TEC-3419).
5. TEC-3426: decide the two unmerged follow-up branches, the Low bugs and the parked fast-typing bug.

## Open items to ask Nadeem

- The list of about 80 deferred small items: ask before changing any file it names.
- Where the QA plan tab should live outside the artifact.

## How to update

On every commit that touches YSheetStore work, in the same commit:

1. Set **Last updated** and **Branch head when written**.
2. Move finished tasks to `[x]` and add one line under "Done so far" with the commit hash.
3. Update test, typecheck and QA results, including the date they were run.
4. Rewrite "Next things to do".
