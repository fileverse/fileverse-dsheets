# YSheetStore: get-started context

Read this first in a new session. It explains the big task (Linear TEC-3278), what is built, what is pending, and how to pick up a small piece. Companion files: [ysheetstore-progress.md](ysheetstore-progress.md) (task statuses, updated every commit) and [ysheetstore-manual-qa.md](ysheetstore-manual-qa.md) (the critical manual checks, one section per ticket).

Written 2026-12-01 against branch `nk/ysheetstore` at `738bea2`. Facts marked **[unverified]** were read, not run.

## 1. Ground rules for working in this repo

- Work in `/Users/maitrakhatri/Developer/fileverse-dsheet` on the feature branch `nk/ysheetstore`. Do not use git worktrees or copies.
- **Never commit or stage.** Make the change, then tell the user it is ready to commit and give a commit message and description.
- Every change ships with unit tests. Perf or data-loss changes need before and after numbers measured the same way.
- Update `docs/ysheetstore-progress.md` before each commit (header, statuses, "Done so far", next steps), and add or update the ticket's section in `docs/ysheetstore-manual-qa.md`.
- Do not add npm dependencies to the dsheets-templates repo.
- Nadeem Khan (the ticket author) holds a list of about 80 deferred small items. Ask him before changing a file that list names.
- The October design spec (TEC-3278) predates the code. Where they disagree, trust the code.

## 2. What the product is

`fileverse-dsheet` is a React spreadsheet editor package. Two apps use it: dsheets.new and ddocs.new. The editor is a fork of a spreadsheet engine (`src/sheet-engine/`, `luckysheetfile`, dense grid). Several people can edit one sheet at once through Yjs (shared documents), with IndexedDB for local saving and a collaboration server for sync.

## 3. The problem

Engine and Yjs are kept in sync by hand: about 135 `hooks.updateCellYdoc` calls in 27 files. Cells are keyed by position (`row_col`). Consequences:
- Insert, delete, sort or move rows rewrite every shifted cell. An insert near the top of a 100k-cell tab takes about 309 ms and sends 6.4 MB. It collides with concurrent edits (one side is lost).
- Every missed hand-written seam is silent data loss.
- A cell is stored whole, so a style change can overwrite a collaborator's typed value.
- Computed values are stored by whoever recalculates. Undo lives in the engine and can undo a collaborator's edit.

## 4. The solution (concept)

Give every row and column a permanent ID and store everything by ID. One owner, `YSheetStore`, writes all saved data to Yjs. The engine becomes a view over it.

```
 Engine (grid, drawing, formulas)
      |  edit records / Immer patches        ^ collaborator batches, in place
      v                                      |
 Binding (src/sheet-binding)  -- position <-> ID translation, recalculation, self-check
      |  commands                            ^ change batches
      v                                      |
 YSheetStore (src/sheet-store)  -- Yjs doc, v2 layout, undo, migration
      |
 IndexedDB + collaboration server (attached by the editor layer)
```

Key design points (spec decisions, with what the code actually does):
- **Layout v2:** flat top-level Yjs maps of plain JSON, keyed `<root>/meta` (workbook level) and `t/<tab>/cells` (per tab, no root, since 2026-12-02) (see `src/sheet-store/layout.ts`). `meta.format` is `2`. No nested Yjs types, because two clients creating the same nested map lose one side.
- **IDs:** row IDs are 10 base62 characters, column IDs 6 (`ids.ts`). Migrated rows use `m_<n>`. Tab IDs: uuid from the engine today; imported v1 tabs get `t` plus 12 hex.
- **One key per concern:** value, each style property, link and computed result are separate keys. The number format `ct` stays with the value. Range formats and per-cell formats resolve by rule: per-cell beats range, then higher `seq`, then higher range ID.
- **Formulas** are stored as tokens naming IDs (`formula/convert.ts`), so inserts inside a range just work.
- **Results map:** computed values live in their own map as a cache. Clients recalculate after a collaborator's change and write if their result differs (relative tolerance 1e-12), after a random 200 to 800 ms delay.
- **Undo:** one `Y.UndoManager`, local origin only, one action per step.
- **Store API:** `apply(commands)` plus `writeResults`, `writeAnchors`, `writeEntries`, `readTab`, `readCells`, `snapshot()`, `undo/redo`, `compact`, `onChange`. Async and message-shaped so it can move to a worker later. It imports only `yjs`.
- **Migration (milestone 5, not wired):** `migrateV1`, `openV1AsV2`, and a v1 inbox (`v1/inbox.ts`) that replays old clients' cell edits and blocks a tab if an old client changes its row or column count.
- **Self-check:** after 30 s idle (max wait 300 s) the binding compares the shown tab with the store and redraws from the store.
- **Flag:** the `sheetStore` prop turns it on. With it off the editor behaves as before.

## 5. Where the code is

| Path | What |
| -- | -- |
| `src/sheet-store/` | store core: `types.ts`, `store.ts` (about 1,600 lines), `layout.ts`, `order.ts`, `ranges.ts`, `results.ts`, `formula/`, `v1/` (migration, inbox) |
| `src/sheet-binding/` | binding: `binding.ts` (lifecycle, queue, self-check), `translate.ts` (engine edit to commands), `apply-batch.ts`, `apply-orders.ts`, `recalculate.ts`, `comments.ts`, plus per-feature files and about 70 test files |
| `src/sheet-binding/testing/bound-engines.ts` | test harness: two bound engines over two stores with a relay that can delay delivery |
| `src/sheet-engine/react/components/Workbook/store-binding.ts` | where the Workbook hands its edits to the binding |
| `src/editor/hooks/use-sheet-store.ts`, `src/editor/components/store-mode-hooks.ts` | editor wiring; in store mode the v1 write hooks are dropped |
| `src/editor/utils/format-gate.ts` | format gate (on `main`) |
| `demo/` | demo app (`demo/src/App.tsx`) |
| `docs/perf/` | Stabilize (P1) docs and benchmarks, `docs/perf/bench/sheet-store-bench.ts` |

Suggested reading order: `sheet-store/types.ts`, `store.ts`, then `sheet-binding/binding.ts`, `translate.ts`, `apply-batch.ts`, `apply-orders.ts`, then `Workbook/store-binding.ts`, then the editor wiring.

## 6. Status

Build order (spec section 10): 1 format gate (shipped), 2 store core (done), 3 binding behind the flag (built, PR #476 is a draft, QA not done), 4 apps adopt (spec A slices 1 to 3 built, see the progress file), 5 migrate on open and delete old seams, 6 worker, 7 clear v1 data.

Branch `nk/ysheetstore`: 8 commits on `main` (`957f185`). The first three are the store core, a store fix and the binding. The next three (2026-11-30, Nadeem) are demo and editor fixes so a second window or incognito window can join through collaboration: demo keeps collaboration on in store mode, the editor renders a store-mode sheet when collaboration is on, the demo connects on open. Then Maitra's TEC-3417 and TEC-3416 (local, not pushed).

Verified on 2026-12-01: `npx vitest run --dir src` gave 1,618 passed and 1 skipped (169 files) and `npx tsc --noEmit -p tsconfig.json` is clean, on `51317f1` plus the uncommitted TEC-3418 change. TEC-3417 (`a4551e7`) and TEC-3416 (`51317f1`) are committed locally and not pushed; TEC-3418 is done but uncommitted; see the progress file.

Old seams are intact: `main` and the branch both have 135 `hooks.updateCellYdoc` matches. They go in milestone 5.

## 7. Pending work (all assigned to Maitra; ticket detail lives in Linear)

Order from the handoff. Agent notes are the file pointers the tickets give.

**Before PR #476 leaves draft**
- **TEC-3415 QA pass:** run the QA plan (12 sections, in the handoff doc's "QA plan" tab) in two windows and report differences. Time a 104,000-cell sheet: open, edit to paint, a collaborator's change, a sort. Test files exist in `~/Downloads/dsheet-qa/` (`small.csv`, `two-tabs.xlsx`, `large-3000.csv`).
- **TEC-3416 crypto unit (done, committed `51317f1`):** a single-cell reference to a crypto cell sets the unit, so `=C1*2` shows "18.00 ETH". Extend the range scan in `src/sheet-engine/core/modules/formula-common.ts` (already sets `cryptoDenomination` for ranges); worker path in `formula-snapshot-eval.ts`; agreement tests in `formula-worker-agreement.test.ts`.
- **TEC-3417 load error (done, committed `a4551e7`):** catch the `binding.load()` rejection in `src/editor/hooks/use-sheet-store.ts`, report via `onSheetStoreEvent`, with a test.
- **TEC-3418 background job (done, uncommitted):** when a collaborator's change arrives mid-job, rebuild the job from the cells it still had to compute (by row and column ID) instead of finishing it on the main thread. `takePendingJob` in `src/sheet-binding/recalculate.ts`, called from `apply-orders.ts`. Harness drains jobs one chunk at a time; existing job tests in `regression-pass.test.ts`.

**Before milestone 4 (changes the stored format)**
- **TEC-3419:** revert the range-end repair so ranges whose end row was deleted are hidden and undo restores them. `repairDeletedEnds` in `store.ts`, `deletedGap` in `order.ts`, `ranges.ts`, the optional `next` on deleted marks in `types.ts`, `range-end-repair.test.ts`. Binding side: `translate.ts`, `range-sync.ts`, a clean-up name recalculation in `binding.ts` (check which depend on the repair). Re-check the randomized two-client behaviour for rows inserted by a row-shifting recipe afterwards. The older behaviour is in `135b3ce`.
- **TEC-3420:** short tab IDs and a short root key in store mode (about 53 bytes per cell against about 132). Root key is `dsheetId` in `use-sheet-store.ts`; new tab IDs come from the engine's uuids, mapped in `tab-sync.ts`; imported v1 tabs already get short IDs (`v1/import.ts`). First check no host keeps two sheets in one Yjs doc.

**Engine bugs, TEC-3426** (they also happen with the flag off; each fix is its own PR to `main`; Linear has the full table of 17). High priority: false `#CIRC!` after a sort or drag-move (fix known: `resetDependencyIndexes()` instead of `markDepGraphIncomplete()` in `sort.ts` and `moveCells.ts`); undo crash on a null cell (`applyHistoryPatches` in `Workbook/index.tsx`); cross-sheet range skips a cell; own row insert during a background recalculation; fast typing loses edits; edit lands on the wrong tab (`formulaCache.rangetosheet`).

**Later:** TEC-3425 long formula chains (`keysOnCycles` in `core/modules/formula.ts`); TEC-3427 milestone 4 (apps adopt the store; six host notes); before release TEC-3421 network formulas, TEC-3422 IndexedDB failure opens a default sheet, TEC-3423 widen the self-check, TEC-3424 viewers skip live-query refresh.

## 8. Running things

Tests (in the repo):

```bash
npx vitest run --dir src
```

Demo (a server from this repo may already be on 5173; `npm run dev` in `demo/` uses 5000):

```bash
cd demo && npx vite --port 5173 --strictPort
```

Open `http://localhost:5173/?store=1`. A new v2 sheet opens and the address gains `&sheet=dsheet-...`. Open that whole address in a second window of the same browser profile. Incognito or another browser needs collaboration and the invite link (needs `VITE_COLLAB_WS_URL` set **[unverified]**). Wait for the grid in both windows before typing.

Gotchas seen while driving the demo with a browser tool: typing right after a single click on a cell did nothing; double-click the cell, then type. The `[sheet-store]` console events carry counts only, never cell values.

## 9. Known limits and findings

- **Comment markers on peers (found 2026-12-01):** a comment added in Window A shows no marker in Window B. Reproduced in the demo. The anchor and the cell value reach B (Yjs `commentAnchors` has the entry), but the demo's threads are plain React state (`demo/src/App.tsx`, `commentsData`) and are never shared, so B has nothing to attach the anchor to. The marker is drawn in `src/editor/dsheet-editor.tsx` from `commentsConfig.commentsData` re-keyed by `binding.commentKeys()`. Not a store bug. **[unverified]** whether non-store mode behaves the same, and whether the real apps are affected.
- **Plain address in another browser profile** stays on the grey page: without collaboration, sync is a `BroadcastChannel`.
- Accepted limits from the handoff: rule-order drags racing, piled-up format entries, overlapping merges, inline picture data URLs (each move rewrites the bytes), a range stretching over a moved row, hiding the last two tabs at once, a stale dependent result after a double-run edit, worker-path `#CIRC!` on the first pass, host events (`onChange` is not fired for results-only writes and a throwing `onSheetStoreEvent` can stop the queue), a 10,000-row engine limit.
- A randomized two-client test (outside the repo) fails 12 and 13 of 400 cases, mostly from the `=SUM` over a one-cell name bug. Porting it in would help.

## 10. Where the other context lives

- Linear TEC-3278 and sub-issues TEC-3415 to TEC-3427: design spec, per-task detail and agent notes.
- Handoff doc (claude.ai artifact `B5jENmULXJ2U7J3jp7G7Si`, needs sign-in): decisions, known limits, QA plan.
- Draft PR fileverse/fileverse-dsheets#476.
- `docs/perf/` for the Stabilize (P1) work this builds on.

## 11. How to start a small task

1. Check `git branch --show-current` is `nk/ysheetstore` and `git status` is as expected.
2. Pick one ticket from section 7 and read its Linear text.
3. Read the files named in its agent notes, plus the matching test files.
4. Write the failing test first, then the change, then run `npx vitest run --dir src`.
5. Update `docs/ysheetstore-progress.md`.
6. Do not commit. Tell the user it is ready and give the commit message.
