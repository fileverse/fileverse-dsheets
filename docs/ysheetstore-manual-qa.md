# YSheetStore manual QA (per ticket)

Bare-minimum, critical manual checks, one section per ticket. Add or update a section whenever a ticket is worked on, in the same change. Automated tests are listed in each ticket's PR; this file is only what a person must try in a browser.

Last updated: 2026-12-01 (TEC-3418)

| Ticket | Section status |
| -- | -- |
| TEC-3417 failed v2 load | written, run once by Claude on 2026-12-01 (passed) |
| TEC-3416 crypto unit on single-cell references | written, run once by Claude on 2026-12-01 (passed, main-thread evaluator) |
| TEC-3418 background formula job rebuilt on a collaborator's change | written, smoke run once by Claude on 2026-12-01 (passed; the mid-job race was not hit by hand) |
| TEC-3419, 3420, 3426, 3425, 3427, 3421, 3422, 3423, 3424 | not written yet |

## Setup (once)

1. Check out `nk/ysheetstore` and start the demo from the repo:
   ```bash
   cd demo && npx vite --port 5173 --strictPort
   ```
2. Open `http://localhost:5173/?store=1` in Chrome. A new v2 sheet opens and the address gains `&sheet=dsheet-...`.
3. Open DevTools, Console, and type `sheet-store` in the filter box. The demo prints the binding's events there as `[sheet-store] {...}`. Events carry counts and error names, never cell values.
4. Wait until the grid shows, then a few more seconds, before touching it.

Tips: a cold reload after code changes can sit on the grey skeleton for 10 to 20 seconds while the dev server rebuilds; wait before calling it a failure. To type in a cell, double-click it first.

Use a fresh sheet (open `?store=1` with no `&sheet=`) for every test below. Do not reuse a sheet you corrupted.

## How to add a section

Copy this block under the previous section:

```text
## TEC-XXXX short name
What changed: one line.
Steps: numbered, each with the exact thing to do.
Expected: what you see.
Fails if: what counts as a bug.
Status: date, who ran it, result.
```

Keep it to the checks that would catch a real regression. Skip anything a unit test already covers well.

---

## TEC-3417 failed v2 load reports an event

**What changed:** if loading a v2 sheet throws, the editor now reports a `load-failed` event through `onSheetStoreEvent` (the demo prints it to the console). Before, the sheet stayed on the grey skeleton with no event at all.

**Test A: a failed load is reported**
1. Open `http://localhost:5173/?store=1`, wait for the grid, type any value in a cell (double-click, type, Enter).
2. In the Console, paste this and press Enter. It writes a deliberately broken cell into the saved sheet. It should print `written ...`.
   ```js
   (() => {
     const y = window.ydocRef.current || window.ydocRef;
     const id = new URLSearchParams(location.search).get('sheet');
     const tab = [...y.share.keys()].find((k) => k.startsWith(id + '/t/') && k.endsWith('/cells')).slice(0, -'cells'.length);
     const rows = y.getArray(tab + 'rows').toJSON();
     const cols = y.getArray(tab + 'cols').toJSON();
     y.transact(() => {
       y.getMap(tab + 'cells').set(rows[0] + ':' + cols[0], { fx: { s: 'bad', refs: 'not-an-array' }, ct: 'x' });
     });
     return 'written ' + rows[0] + ':' + cols[0];
   })()
   ```
3. Wait 3 seconds, then reload the page (same address).
4. Wait up to 20 seconds with the Console filter on `sheet-store`.

**Expected:** the page stays on the grey skeleton (the editor only reports; showing an error message is the host's job), and the Console shows exactly one line like `[sheet-store] {"type":"load-failed","error":"TypeError"}`.

**Fails if:** no `load-failed` line appears; the line contains cell text, a formula or an error message instead of just an error name; or the line repeats on its own more than once per reload.

**Test B: a healthy load reports nothing**
1. Open `http://localhost:5173/?store=1` with no `&sheet=` (a new sheet).
2. Wait for the grid, then reload once.

**Expected:** the grid shows again after the reload and the Console has no `load-failed` line.

**Fails if:** a `load-failed` line appears for a sheet that loads.

**Status:** 2026-12-01, run by Claude in the built-in browser on the demo (5173): Test A passed (`load-failed` with `TypeError`, grey skeleton stayed). Test B not run separately; the earlier healthy reload of a clean sheet showed no `load-failed`. A person should run both once before the PR leaves draft.

---

## TEC-3416 a single-cell reference to a crypto cell carries the unit

**What changed:** a formula that reads one crypto cell now shows the unit. `=C1*2` over a cell showing "9.00 ETH" shows "18.00 ETH" (before: plain `18`). Both formula evaluators (main thread and background worker) must agree; the automated tests cover the worker, this section covers what you see.

**Setup:** a crypto cell cannot be typed (typing "9.00 ETH" makes text). Create one directly in a fresh sheet.
1. Open `http://localhost:5173/?store=1` (no `&sheet=`), wait for the grid.
2. In the Console, paste and run this. It puts `9.00 ETH` (a number with that display text) in C1.
   ```js
   (() => {
     const y = window.ydocRef.current || window.ydocRef;
     const id = new URLSearchParams(location.search).get('sheet');
     const tab = [...y.share.keys()].find((k) => k.startsWith(id + '/t/') && k.endsWith('/cells')).slice(0, -'cells'.length);
     const rows = y.getArray(tab + 'rows').toJSON();
     const cols = y.getArray(tab + 'cols').toJSON();
     y.transact(() => {
       y.getMap(tab + 'cells').set(rows[0] + ':' + cols[2], { v: 9, m: '9.00 ETH', ct: { fa: 'General', t: 'n' } });
     });
     return 'written C1';
   })()
   ```

**Test A: the unit shows**
1. Double-click E1, type `=C1*2`, Enter. Double-click E2, type `=C1`, Enter. Double-click E3, type `=3*2`, Enter.

**Expected:** E1 shows `18.00 ETH`, E2 shows `9.00 ETH`, E3 shows `6` (no unit).

**Fails if:** E1 shows `18`, E2 shows `9`, or E3 shows an ETH suffix.

**Test B: a collaborator sees the same**
1. With Test A done, open the same address (with `&sheet=...`) in a second window of the same browser and wait for the grid.

**Expected:** the second window shows `18.00 ETH`, `9.00 ETH` and `6` in E1 to E3.

**Fails if:** the second window shows different text from the first.

**Test C: only amounts carry the unit** (rule tightened after the PR #476 review)
1. With Test A done, type in E4 to E8: `=IF(C1>5,1,0)`, `=COUNT(C1:C1)`, `=C1/C1`, `=C1/4`, `=SUM(D1:D1)+C1` (D1 is empty).
2. Type `SOLD OUT` in A1, then `=LEN(A1)` in B1.

**Expected:** E4 shows `1`, E5 shows `1`, E6 shows `1`, E7 shows `2.25 ETH`, E8 shows `9.00 ETH`, B1 shows `8`.

**Fails if:** E4, E5 or E6 shows an ETH suffix, E8 shows `9`, or B1 shows a unit.

**The rule:** only a cell showing a number followed by ETH, SOL or BTC holds a unit. A result keeps it through `+ - * /`, SUM, AVERAGE, MIN, MAX, ABS and ROUND/ROUNDUP/ROUNDDOWN, over cells, ranges or names. Any other function (IF, COUNT, lookups, SUMIF), a comparison, `&`, two different units, or a unit multiplied or divided by a unit gives a plain number. A unit shows at least 2 decimals.

**Status:** Test C not run by hand. 2026-12-01, run by Claude in the built-in browser on the demo (5173): Test A passed (`18.00 ETH`, `9.00 ETH`, `6`). Test B not run. The worker evaluator was exercised only by unit tests, not in the browser.

---

## TEC-3418 a collaborator's change mid-recalculation keeps the job in the background

**What changed:** a recalculation of 15 or more formulas runs as a background job over several frames. When a collaborator's insert, delete or sort arrived mid-job, the editor used to finish the whole job at once on the main thread (about 0.5 s freeze per edit on a 2,000-formula chain). It now rebuilds the job on the formulas' new rows and keeps it in the background. Values must still land on the right rows.

**Limit of this manual test:** with a few dozen formulas the job lasts a few milliseconds, so a person cannot reliably make the collaborator's change land mid-job. This is a smoke test that the flow still ends correct. The timing itself is covered by automated tests (`regression-pass.test.ts`, "a collaborator's change arriving mid-job keeps the job in the background"). To feel the freeze, use a sheet of a few thousand formulas, if you have one.

**Setup:** two windows on one sheet.
1. Open `http://localhost:5173/?store=1` (no `&sheet=`), wait for the grid, then open the same address (with `&sheet=...`) in a second window.
2. In Window A's Console, paste and run this. It puts 1 in A1 and 60 formulas `=$A$1*n` in B2 to B61.
   ```js
   (() => {
     const y = window.ydocRef.current || window.ydocRef;
     const id = new URLSearchParams(location.search).get('sheet');
     const tab = [...y.share.keys()].find((k) => k.startsWith(id + '/t/') && k.endsWith('/cells')).slice(0, -'cells'.length);
     const rows = y.getArray(tab + 'rows').toJSON();
     const cols = y.getArray(tab + 'cols').toJSON();
     const cells = y.getMap(tab + 'cells');
     y.transact(() => {
       cells.set(rows[0] + ':' + cols[0], { v: 1, m: '1', ct: { fa: 'General', t: 'n' } });
       for (let n = 1; n <= 60; n++) cells.set(rows[n] + ':' + cols[1], { f: '=$A$1*' + n });
     });
     return 'written 60 formulas';
   })()
   ```
3. Check both windows show B2 = 1, B3 = 2, B4 = 3 and so on.

**Test A: a row inserted by the other window**
1. In Window A, click A1, type `2`, press Enter. (Replace the 1, do not append to it.)
2. At once, in Window B, right-click the row number 3, choose "Insert 1 rows above".
3. Wait 3 seconds.

**Expected:** in both windows A1 is 2, the new empty row is row 3, and B2, B4, B5... show 2, 4, 6... (each formula is its own number times A1, one row lower than before from row 4 on). Nothing flickers back to the old values, and the page does not freeze.

**Fails if:** a value sits on the wrong row, any value is still the old one (rate 1) after 3 seconds, the two windows disagree, or the page freezes.

**Test B: a row deleted by the other window**
1. Repeat Test A's step 1, typing a new number (for example `3`).
2. At once, in Window B, right-click the row number 10, choose "Delete selected Row".

**Expected:** in both windows the formula that was on row 10 is gone and every other formula shows A1 times its own number.

**Fails if:** a value is stale or on the wrong row, or the windows disagree.

**Reload check:** reload both windows after either test.

**Expected:** the same values appear after reload.

**Status:** 2026-12-01, run by Claude in the built-in browser on the demo (5173), 60 formulas: Test A shape passed (rate edited in A, row inserted in B; both stores held 60 formulas with all stored results equal to rate times n, none wrong). The rate came out as 21 because the typed 2 went in front of the old 1, which does not change what is checked. Test B and the reload check were not run. The mid-job race was not exercised in the browser.

## TEC-3419 a range whose end row a collaborator deleted at the same time is hidden, and undo brings it back

**What changed:** the store no longer moves a range end inward when a collaborator deletes that end row at the same moment the range is written. The range stays stored but is not shown on a client that sees the row gone. Undoing the delete shows it again.

**Setup:** two windows on the same sheet (see Setup). Put some values in A1:A6.

**Test: a format written while the other window deletes its end row**
1. In Window A, select A1:A5. Do not apply the format yet.
2. Get both windows ready: in Window B, right-click row number 5 (do not click Delete yet).
3. Apply bold in Window A and click "Delete selected Row" in Window B as close together as you can. (If you cannot time it, pause the second window's network in dev tools before the first action and release it after the second.)
4. Wait 3 seconds.

**Expected:** Window B shows no bold on rows 1 to 4 (the whole range is hidden, not shrunk). Window A may still show bold on rows 1 to 4 until a reload (known effect until the self-check covers ranges, TEC-3423). After a reload of Window A the bold is gone there too.

**Fails if:** the bold shows on rows 1 to 4 in Window B (that is the old shrink behaviour), or the windows throw errors.

**Undo check:** in Window B press undo once.

**Expected:** row 5 is back and the bold shows on A1:A5 in both windows.

**Fails if:** the bold does not come back, or only on rows 1 to 4.

**Status:** not run by hand. Covered by `hidden-end-ranges.test.ts` (merge, format, validation, conditional format, name, filter; delivery in every order) and `fix-wave-names.test.ts`.

## TEC-3420 new, copied and imported tabs get short IDs (store mode)

**Setup:** demo in store mode (`?store=1`), two windows on the same sheet (see Setup).

**Test A: add and copy a tab**
1. In Window A, click the "+" to add a tab. Then right-click a tab, choose the copy option.
2. In the browser console of Window A run `window.__sheetStoreTabs?.()` if the demo exposes it, or look at the tab names in Window B. (The tab IDs are not shown in the UI; to read them, in the console run the Yjs doc query your setup uses and look at the top-level names `.../t/<tab>/cells`.)

**Expected:** the new tab and the copy appear in both windows; their IDs in the Yjs names are `t` plus 12 hex characters (not 36-character uuids). The copy has the same cells as the original.

**Fails if:** a tab is missing in the other window, the copy is empty, or an ID is a uuid.

**Test B: import**
1. Import `~/Downloads/dsheet-qa/two-tabs.xlsx` into the sheet.

**Expected:** both tabs appear in both windows with short IDs, formulas still show their values.

**Status:** not run by hand. Covered by `short-tab-ids.test.ts` (add, copy, import) and `layout-size.test.ts` (bytes per cell).

## TEC-3420 per-tab types carry no root key

**Setup:** demo in store mode (`?store=1`), a new sheet (sheets made before this change open with empty tabs), the same address in a second tab of the same browser window.

**Test:** type `5` in A1 and `=A1*2` in A2, add a tab, insert a row above row 1, type a value in the second window, reload the first.

**Expected:** both windows match before and after the reload; the formula reads `=A2*2` and shows 10.

**Status:** run once in the demo on 2026-12-02 (BroadcastChannel, no collaboration server): passed. Adding a tab was seen in both windows; its contents were not edited. Copy tab, import and the collaboration server were not run.

## TEC-3427 slice 1, task 1: content inspection

**Setup:** none. `inspectDsheetContent` is not exported from the package until slice 1 task 4, and no screen uses it.

**Test:** nothing to run by hand yet. The moved `computeHasContent` still drives `onContentChange`: in the demo with the flag off, `hasContent` should be false for a new sheet and true after typing in a cell.

**Status:** not run by hand. Covered by `content/inspect.test.ts` and `content-change.test.ts`.

## TEC-3427 slice 1, task 2: content merge

**Setup:** none. `mergeDsheetUpdates` is not exported from the package until slice 1 task 4, and no host calls it.

**Test:** nothing to run by hand yet.

**Status:** not run by hand. Covered by `content/merge.test.ts`, and by `content/inspect.test.ts` for updates that miss their base.

## TEC-3427 slice 1, task 3: moving a sheet to a new root

**Setup:** none. `moveDsheetToRoot` is not exported from the package until slice 1 task 4, and no host calls it.

**Test:** nothing to run by hand yet.

**Status:** not run by hand. Covered by `content/move.test.ts`.

## TEC-3427 slice 1, task 4: the `./content` subpath

**Setup:** `npm run build`.

**Test:** from Node, import `@fileverse-dev/dsheet/content` and call `inspectDsheetContent` on the bytes of a real exported sheet. Expected: `ok`, one root, `format` 1, `hasContent` true.

**Status:** run on 2026-12-02 only with an empty doc from the repo root: the import worked and returned `empty`. Node printed a `MODULE_TYPELESS_PACKAGE_JSON` warning (the package has no `"type": "module"`). Not run on a real sheet or from a host app.

## TEC-3427 slice 2, task 1: reading v1 sheet bytes

**Setup:** none. `readDsheetSheets` is not exported from the package until slice 2 task 5, and no screen or host uses it.

**Test:** nothing to run by hand yet.

**Status:** not run by hand. Covered by `content/read.test.ts`.

## TEC-3427 slice 2, task 2: reading v2 sheet bytes

**Setup:** none. `readDsheetSheets` is not exported from the package until slice 2 task 5, and no screen or host uses it.

**Test:** nothing to run by hand yet.

**Status:** not run by hand. Covered by `content/read-v2.test.ts`.

## TEC-3427 slice 2, task 3: XLSX builder split

**Setup:** the demo, or a host linked to this build.

**Test:** open a sheet with values, a formula, a merge, a dropdown, a fill and a named range. Export to XLSX and to ODS, and open both files. Expected: the same content as before this change. With a filter on, the export still shows the "Filters are not supported in Export" warning.

**Status:** not run by hand. `editor/utils/xlsx-build.test.ts` compares the XLSX of one rich sheet with a snapshot taken before the move. ODS and the filter warning have no test.

## TEC-3427 slice 2, task 4: XLSX export from sheet bytes

**Setup:** a development build or script that calls `exportContentToXLSXBytes` with the bytes of a real sheet. No screen uses it yet.

**Test:** export a real v1 sheet and a real v2 sheet. Open both files in a spreadsheet app. Expected: values, formulas, number formats, dates, merges, dropdowns, checkboxes, conditional formats, images, rich text, borders on filled cells and named ranges look as in the editor.

**Status:** not run by hand and not opened in a spreadsheet app. Covered by `editor/utils/xlsx-export-content.test.ts`.

## TEC-3427 slice 2, task 5: the `./content-read` subpath

**Setup:** `npm run build`.

**Test:** from Node, import `@fileverse-dev/dsheet/content-read` and call `readDsheetSheets` on the bytes of a real sheet. Export a real v2 sheet from bytes in a development build and open the file in a spreadsheet app. Also copy and paste cells in the editor, with a merged cell in the target and with a formula in the source: two `lodash` calls in that code changed how they are imported. Expected: the read returns every tab, the file looks as in the editor, and paste behaves as before.

**Status:** run on 2026-12-02 only from the repo root in Node on the rich test fixture, v1 and v2 bytes: both reads returned `ok`. Not run on a real sheet, from a host app, in a spreadsheet app or in the editor.

## TEC-3427 slice 3, task 1: sheet mode helpers

**Setup:** none. The editor does not use the helpers until task 2.

**Test:** nothing to run by hand.

**Status:** not run by hand. Covered by `editor/utils/sheet-mode.test.ts` and `editor/hooks/use-sheet-format.test.ts`.

## TEC-3427 slice 3, task 2: the editor opens a sheet in the mode its format needs

**Setup:** `cd demo && npx vite --port 5173`. In the demo, `?store=1` and no `store=1` use different local databases, so a sheet made with one is empty under the other. To open a v2 sheet with the prop off, copy the `updates` rows of the IndexedDB database `tab-<sessionStorage 'dsheet-demo-tab'>` into a new database named by the sheet ID (stores `updates`, auto-increment, and `custom`). Keep the browser visible: in a hidden pane screenshots can show a stale loading skeleton.

**Test:**

1. `?store=1`, new sheet: type in A1. The value shows.
2. Open that sheet without `store=1` (after the copy above): the value shows, another cell can be edited, and both survive a reload. The stored doc is still format 2 with an empty v1 array.
3. New sheet without `store=1`: it is v1, a cell can be edited, and the value survives a reload. The stored doc has no format key.
4. With collaboration: join, with the prop off, a room whose sheet is v2. The sheet opens in store mode and stays editable.
5. A sheet with format above 2: the locked message shows and no workbook is shown.
6. A v2 sheet with a data block: it refreshes without writing a v1 array.

**Status:** 1 to 3 run once in the demo on 2026-12-03. 4 to 6 not run. Covered by `editor/utils/sheet-mode.test.ts`, `editor/utils/bootstrap-sheets.test.ts`, `editor/utils/format-gate.test.ts` and `editor/hooks/use-editor-sync.test.ts`.

## TEC-3427 slice 3, task 3: fixed IDs for the new-sheet seed

**Setup:** with collaboration, or two local copies of one new sheet that sync later.

**Test:**

1. Create the same new v2 sheet on two devices while they are offline from each other, type in a different cell on each, then connect them: one tab, 84 rows, 60 columns, both values.
2. Delete a row and insert a row after the merge: both copies show the same order.
3. On each device, insert a row after row 2 before connecting: both rows sit after row 2 on both copies.
4. Do 3, but close both before they sync, then reopen with the merged content: same result.
5. Known open case: move a row before connecting. On one of the two devices the move is undone.
6. Rename the first tab on one device before connecting: both copies show the new name. Repeat with the other device renaming.
7. On one new sheet: rename the first tab, undo (the tab reads `Sheet1`), redo, reload.

**Status:** 7 run once in the demo on 2026-12-03; the rest not run by hand. 1 to 4, 6 and 7 are covered by `editor/utils/init-store-sheet.test.ts`; 5 was seen only in a throwaway store test.

## TEC-3427 slice 3, task 4: import into a mounted editor

**Setup:** `cd demo && npx vite --port 5173`, open `?store=1` (a new v2 sheet).

**Test:**

1. Toolbar, Import .csv, "Insert new sheet(s)": a new tab holds the CSV, and it survives a reload.
2. The same with .xlsx and .ods, and with the other import locations.
3. As a host, call `handleCSVUpload` with the editor handle and no options: the CSV lands in the sheet.
4. An import that cannot write (a read-only v2 sheet, or one still loading) shows an `Import failed` toast and changes nothing.
5. On a v1 sheet, import still works as before.

**Status:** 2026-12-03, in the demo: 1 run for CSV (reload checked on the tab from 3); 3 run from the console; the toast was shown by calling `catchImportFailure` directly. 2, 4 as a user flow, and 5 not run. Covered by `editor/utils/import-target.test.ts` and `editor/utils/csv-store-import.test.ts`.

## TEC-3427 slice 3, task 5: v2 bytes from a spreadsheet file

**Setup:** a host, or the demo console: `importSpreadsheetFile(file, { type, dsheetId, format: 2 })`, then open the bytes under that `dsheetId`.

**Test:**

1. XLSX with styles, merges, a link, validation, conditional formatting and an image: the sheet opens in v2 and looks like the v1 import of the same file.
2. CSV and ODS: same.
3. A file with no sheets rejects with `No sheets were imported`.
4. Without `format`, the result is a v1 sheet as before.
5. Known open case, v1 and v2 alike: a formula with no stored result in the file can show blank until a cell it uses is edited.

**Status:** 2026-12-03, in the demo: 1 run with an XLSX built from the rich fixture (looked the same as v1; a blank formula seen on the first load is case 5); 2 to 4 not run by hand. Covered by `editor/utils/spreadsheet-import-v2.test.ts` and `sheet-store/v1/import-plan.test.ts`.

## TEC-3427 slice 3, task 6: snapshot flush and host notes

**Setup:** `cd demo && npx vite --port 5173`, open `?store=1` without a `sheet` parameter (a new v2 sheet). A host is needed for 2 to 4.

**Test:**

1. Edit two cells a few seconds apart: the console shows the `onChange reports no sheet data` warning once, and the host still gets the encoded update.
2. As a host, call `editorStateRef.getContentSnapshot()` right after an edit: the returned bytes hold it.
3. As a host, throw inside `onSheetStoreEvent`: later edits are still saved.
4. A production build of a host shows no warning.
5. On a v1 sheet, `onChange` passes the sheet data as before, with no warning.

**Status:** 2026-12-03, in the demo: 1 run. 2 to 5 not run by hand. 2 to 4 are covered by `editor/utils/snapshot-flush.test.ts`, `sheet-binding/event-guard.test.ts` and `editor/utils/legacy-on-change.test.ts` (unit level; the editor wiring has no test).

## TEC-3427 slice 3: whole slice

**Setup:** `cd demo && npx vite --port 5173`. New v2 sheets opened one after another in the same browser tab each start empty.

**Test:**

1. Open a v2 sheet without `?store=1`: it opens as v2.
2. A v2 sheet that arrives over collaboration after the editor mounted: editable, and its data blocks show without a reload.
3. Toolbar import of CSV and XLSX into a v2 sheet: the content lands and survives a reload.
4. Import into a read-only v2 sheet: the `Import failed` toast, nothing changes.
5. Export a v2 sheet to CSV: the shown tab's values, formula results and dates as shown.
6. Export a v2 sheet to JSON: every tab, with `celldata` and no `data`.

**Status:** 2026-12-03, in the demo: 5 and 6 run by calling the export functions on the editor handle with the download captured (one tab); 1 and 3 (CSV only) run earlier in the slice; 2 and 4 not run by hand. 5 and 6 are covered by `editor/utils/store-export.test.ts`.

## PR 491 store bugs: STR-05, TAB-01, TAB-02

**Setup:** `cd demo && npx vite --port 5173`, open `?store=1`.

**Test:**

1. A1:A5 = 5, 3, 1, 4, 2; B1:B5 = `=A1*10` to `=A5*10`; A6 `=SUM(A1:A5)`; C1 `=A3`. Sort A1:B5 ascending: C1 stays `=A3` (3), A6 stays `=SUM(A1:A5)` (15), before and after a reload.
1b. Step 1 again without `?store=1` (v1): the same formulas and results, before and after a reload.
2. Add a tab and type at once: the new tab is shown and holds the text. The same for a copied tab.
3. Rename a tab to `2026`, refer to it as `='2026'!A1`: the quotes stay, also after a reload.

**Status:** not run by hand.

## EDIT-05: text results over a crypto cell

**Setup:** `cd demo && npx vite --port 5173`.

**Test:** C1 = 9 with currency ETH. `=IF(C1>5,"big","small")` and `="Total: "&C1` show text with no `NaN ETH`; `=C1*2` still shows an ETH amount.

**Status:** not run by hand.

## CON-03: edits beside a sorted range follow their row

**Setup:** `cd demo && npx vite --port 5173`, open `?store=1`, start collaboration and open the invite link in a second window.

**Test:**

1. A1:A5 = 5, 3, 1, 4, 2, nothing else in rows 1-5. Wait until both windows show it.
2. Take both windows offline. In A, select A1:A5 and sort ascending. In B, type `99` into A2 and `note` into C2.
3. Reconnect both. Both windows show A1:A5 = 1, 2, 99, 4, 5, `note` in C3 and nothing in C2, also after a reload.

**Status:** not run by hand. The same steps pass between two bound engines in `sort-move.test.ts`.

## STR-11: a formula moved by a cell shift

**Setup:** `cd demo && npx vite --port 5173`, open `?store=1`.

**Test:**

1. A1:C3 = `a1` to `c3`; E1 = `=B3`.
2. Insert cells and shift right at B2; insert cells and shift down at A2; delete cells and shift left at C1; delete cells and shift up at B1. D1 holds `=B3` and shows `b3`, B3 is empty.
3. Start collaboration and open the invite link in a second window, then repeat steps 1 and 2 on a new tab of the first. Both windows end with D1 showing `0`.

**Status:** not run by hand. The same steps pass between two bound engines in `move-cells.test.ts`.

## FILE-01: number formats in XLSX export

**Setup:** `cd demo && npx vite --port 5173`; run once with `?store=1` and once without.

**Test:**

1. Type `0.25` in C2 and set its format to Percent. Type a date in C3.
2. Import an xlsx holding a `#,##0.00` cell and a `0.00%` cell as new sheets.
3. Export to XLSX and open it: C2 is a percentage, C3 a date, and the imported cells keep their formats. Export to ODS and check the same.

**Crypto cells (PR #476 review):** convert a cell holding a dollar amount to ETH, put `=<that cell>*4` beside it, and export to XLSX. Both cells in the file hold the ETH amounts the sheet shows, as numbers with an ETH format, not the dollar value. CSV export is unchanged and still writes the stored dollar value.

**Status:** not run by hand. XLSX is covered by `xlsx-build.test.ts` and `store-export.test.ts`; ODS has no test.

## FILE-01 and FILE-02: self-check after an xlsx import in two windows

**Setup:** `cd demo && npx vite --port 5173`; open `?store=1&selfCheckMs=2000` and open the resulting URL in a second tab.

**Test:**

1. Make an xlsx with a number in A1 and, on a second sheet with no number format on the cell, a formula reading it.
2. In window A, import it with "Insert new sheet(s)". In both windows open each tab and wait five seconds on it.
3. Repeat on a new sheet with "Replace dSheet".

**Expected:** no `self-check-mismatch` line from `[sheet-store]` in either console.

**Status:** not run by hand. A script ran these modes between two demo pages on 2026-12-04 (see the progress file). Covered by `import-edges.test.ts`.
