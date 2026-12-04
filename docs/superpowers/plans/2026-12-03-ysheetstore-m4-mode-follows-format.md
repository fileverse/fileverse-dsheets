# YSheetStore M4 slice 3: mode follows format, seed IDs, imports, snapshot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The editor opens any sheet in the mode its stored format needs, two seeds of a new v2 sheet converge, imports work or fail loudly for v2, and snapshots include edits already committed.

**Architecture:** The mode is read synchronously from `<root>/meta.format` during render; the `sheetStore` prop only picks the format of a new sheet. Importers find the mounted editor's binding through the editor handle hosts already pass. Headless v2 import reuses the existing parsers and the same command builder as `SheetBinding.importSheets`.

**Tech Stack:** TypeScript, React 18 (`useSyncExternalStore`), Yjs, Vitest (Node, no DOM, no testing library).

**Spec:** `docs/superpowers/specs/2026-12-02-ysheetstore-m4-content-api-design.md` (sections 5.5 import part, 5.6, 6, 7, 10, 13, 15 item 3)

**Status:** [Unverified] Nothing in this plan is built or run. Code facts come from reading `nk/ysheetstore` at `9496757`.

## Global Constraints

- Work in the repo on `nk/ysheetstore`. No worktrees or copies.
- **Never commit or stage.** At the end of each task, report that it is ready and give the commit message.
- Update `docs/ysheetstore-progress.md` and `docs/ysheetstore-manual-qa.md` before each commit.
- Every change ships with unit tests. No new npm dependency, test libraries included: logic is extracted from hooks and tested as plain functions.
- No change in behaviour for v1 sheets.
- Only creation reads the `sheetStore` prop. Everything else reads the mode.
- The default workbook is never written into a doc that is not new.
- The format gate supports 2 for every client on this package. `isFormatLocked` keeps blocking v1 writers on any format above 1.
- Locked message, exact: `This sheet was updated. Reload to continue.`
- Errors in logs and events carry names or fixed text, never sheet data.
- Hosts need no new argument for CSV or XLSX import into a mounted editor.
- `importSpreadsheetFile` `format` defaults to 1.
- No `editorHandle.snapshot()`; `editorStateRef.getContentSnapshot()` is extended.
- Before Task 2: Nadeem keeps a list of deferred items. This slice changes `sheet-binding/binding.ts`, `sheet-store/store.ts`, `editor/contexts/editor-context.tsx`, `editor/dsheet-editor.tsx` and both import files.

## Departures from the spec (confirm before building)

1. Spec section 6 puts "local store synced" on creation. v2 creation keeps that rule. v1 creation does **not** gain it, because that would change v1 behaviour when IndexedDB fails.
2. Format above 2 renders no workbook at all, so a migrated sheet never shows its old v1 content.

## Review Focus

1. A migrated sheet (v1 array and v2 types) opened with the prop off: the old v1 content must not show, not even for one frame. (Tasks 1, 2)
2. Two devices seed the same new sheet offline and both type: one tab, both values. (Task 3)
3. Import into a v2 sheet that is read-only or not loaded yet: an error the user sees, doc unchanged. (Task 4)
4. A format 3 value arriving mid-session: no default workbook appears and nothing is written. (Tasks 1, 2)
5. A host `onSheetStoreEvent` that throws: later edits still reach the store. (Task 6)

## File Structure

| File | Responsibility |
| -- | -- |
| `src/editor/utils/sheet-mode.ts` | Format to mode, format subscription, which workbook may render |
| `src/editor/hooks/use-sheet-format.ts` | `useSyncExternalStore` over the subscription |
| `src/editor/utils/init-store-sheet.ts` | Fixed seed IDs |
| `src/editor/utils/import-target.ts` | Handle to binding, and where an import may write |
| `src/sheet-store/v1/import.ts` | `planImport`, shared by the binding and headless import |
| `src/editor/utils/v2-import.ts` | Parsed sheets to clean v2 bytes |
| `src/editor/utils/snapshot-flush.ts` | Flush, then snapshot |

---

### Task 1: Mode helpers (no behaviour change)

**Files:**
- Create: `src/editor/utils/sheet-mode.ts`, `src/editor/hooks/use-sheet-format.ts`
- Test: `src/editor/utils/sheet-mode.test.ts`

**Interfaces:**
- Consumes: `readFormatVersion` (`utils/format-gate`).
- Produces:
  - `type SheetMode = 'v1' | 'store' | 'locked'`
  - `sheetModeForFormat(format: number): SheetMode` (2 is `store`, above 2 `locked`, else `v1`)
  - `subscribeSheetFormat(doc: Y.Doc, dsheetId: string, onChange: () => void): () => void`
  - `shouldRenderSheet(args: { mode: SheetMode; storeLoaded: boolean; v1SheetCount: number; isNewSheet: boolean; createAsStore: boolean }): boolean`
  - `useSheetFormat(doc: Y.Doc | null, dsheetId: string): number` (1 without a doc)

- [ ] **Step 1: Write the failing tests**

```ts
it.each([[1, 'v1'], [2, 'store'], [3, 'locked']])('format %i is %s', (f, mode) => {
  expect(sheetModeForFormat(f)).toBe(mode);
});
it('a migrated sheet is a store sheet', () => {
  // richMigrated() applied to a doc: sheetModeForFormat(readFormatVersion(doc, RICH_ROOT)) === 'store'
});
it('reports a format that arrives later, and stops when unsubscribed', () => {
  // subscribe on an empty doc; apply filledV2(); onChange called; readFormatVersion is 2
  // unsubscribe; set meta.format 3; no further call
});
it.each([
  // mode, storeLoaded, v1SheetCount, isNewSheet, createAsStore, expected
  ['store', true, 0, false, false, true],
  ['store', false, 3, true, false, false],
  ['v1', false, 1, false, true, true],
  ['v1', false, 0, true, false, true],
  ['v1', false, 0, true, true, false],
  ['v1', false, 0, false, false, false],
  ['locked', false, 3, true, false, false],
])('renders a workbook: %s %s %s %s %s -> %s', ...);
```

- [ ] **Step 2: Run to see it fail**

Run: `npx vitest run src/editor/utils/sheet-mode.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement both files**

`subscribeSheetFormat` observes `doc.getMap(`${dsheetId}/meta`)`. The hook reads `readFormatVersion` in the snapshot function, so the first render after a change already sees it.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/editor/utils/sheet-mode.test.ts && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(editor): derive the sheet mode from the stored format`

---

### Task 2: Wire the editor to the mode

**Files:**
- Modify: `src/editor/utils/format-gate.ts`, `src/editor/hooks/use-editor-sync.tsx`, `src/editor/hooks/use-sheet-store.ts`, `src/editor/hooks/use-editor-data.tsx`, `src/editor/hooks/use-celldata-compaction.ts` call site, `src/editor/contexts/editor-context.tsx`, `src/editor/dsheet-editor.tsx`, `src/editor/components/editor-workbook.tsx`, `src/editor/types.ts` (prop doc comment)
- Test: `src/editor/utils/format-gate.test.ts`, `src/editor/hooks/use-editor-sync.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `formatLockedFor(doc: Y.Doc, dsheetId: string): boolean` (above `STORE_SUPPORTED_FORMAT`)
  - `watchFormatGate` default `supported` is `STORE_SUPPORTED_FORMAT`
  - `useEditorSync` loses its `sheetStore` parameter
  - `useSheetStore` replaces `enabled: boolean` with `format: number` and drops its own format state
  - Context field `sheetStore: boolean` becomes `sheetMode: SheetMode`; `createAsStore: boolean` carries the prop

- [ ] **Step 1: Write the failing tests**

```ts
it('locks nothing at format 2 and locks at 3', () => {
  // formatLockedFor false for meta.format 2, true for 3
  // watchFormatGate(doc, id, onLocked): not called at 2, called once with 3
});
it('still stops v1 writers on a v2 sheet', () => {
  // isFormatLocked(v2Doc, id) === true
});
it('merges published v2 content on bootstrap without a sheetStore flag', () => { /* use-editor-sync.test.ts, in that file's existing style */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/editor/utils/format-gate.test.ts src/editor/hooks`
Expected: the new tests FAIL. Existing assertions that expect a lock at 2 for a prop-off client are the behaviour this task changes; list each one you edit in the report.

- [ ] **Step 3: Wire**

- Context: `const format = useSheetFormat(ydocRef.current, dsheetId)`, `sheetMode = sheetModeForFormat(format)`. Pass `sheetMode === 'store'` to `useEditorData` as `storeMode`.
- `useEditorData`: in store mode the bootstrap uses `plain = []` and never reads the v1 array. The v1 observer effect and `rehydrateWorkbookFromYdoc` do nothing in store mode or locked mode, with the mode in their dependency lists, so a flip detaches the observer.
- `useCelldataCompaction`: pass `isReadOnly: isReadOnly || sheetMode !== 'v1'`.
- `dsheet-editor.tsx`: `shouldRenderSheet` from Task 1. The new-sheet effect branches on `createAsStore`; its v1 branch is unchanged.
- `editor-workbook.tsx`: return `null` when `sheetMode !== 'v1' && !sheetStoreState` (replaces the `readStoreFormat` check). The data-block effect writes the v1 list only when `sheetMode === 'v1'`.
- `types.ts`, `sheetStore`: `/** Format of new sheets: v2 through the sheet store when true. Existing sheets open by their stored format. */`

- [ ] **Step 4: Confirm only creation reads the prop**

Run: `grep -rn "sheetStore\b" src/editor --include='*.tsx' --include='*.ts' | grep -v test`
Expected: only the prop declaration and pass-through, `createAsStore`, and import paths. No other branch on it.

- [ ] **Step 5: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: all pass (1 skipped as before), tsc clean.

- [ ] **Step 6: Browser check in the demo**

Start the demo (`cd demo && npx vite --port 5173 --strictPort`).
1. `?store=1`: new sheet opens, type a value.
2. Same address without `store=1`: the value shows, the cell is editable, and an edit survives reload.
3. A new sheet without `store=1` is v1 and editable.
Expected: all three, no console errors. Report what was and was not run. Data blocks and format arriving over collaboration need `VITE_COLLAB_WS_URL`; if unset, say they were not checked.

- [ ] **Step 7: Update docs and report ready**

Message: `feat(editor): open a sheet in the mode its format needs`

---

### Task 3: Fixed IDs for the new-sheet seed

**Files:**
- Modify: `src/editor/utils/init-store-sheet.ts`
- Test: `src/editor/utils/init-store-sheet.test.ts`

**Interfaces:**
- Produces: `SEED_TAB_ID = 'tfirst'`; row IDs `s_0` to `s_83`; column IDs `s_0` to `s_59`. `_` is not base62, so no random ID has this form, and the `s_` prefix is not the migrated `m_`.

- [ ] **Step 1: Write the failing tests**

```ts
it('two seeds merged show one tab of 84 by 60', async () => {
  // seed docs a and b separately; apply each other's update
  // store.open(): tabs length 1, id SEED_TAB_ID; readTab rows 84, cols 60
  // storeHasContent false
});
it('keeps what both devices typed before they met', async () => {
  // a sets (s_0, s_0), b sets (s_1, s_1) through its store; merge; both values read on both docs
});
it('a row deleted or inserted after a merge behaves on both copies', async () => {
  // merged doc: delete s_0 -> 83 rows, s_0 absent; insert after s_1 -> new row sits between s_1 and s_2
  // sync to the other doc: same order
});
it('survives a formula naming a seeded cell', async () => { /* =A1 written through a bound engine reads back as =A1 after reload */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/editor/utils/init-store-sheet.test.ts`
Expected: the merge tests FAIL with 2 tabs.

- [ ] **Step 3: Use the fixed IDs in `initNewStoreSheet`**

If the delete or insert test fails on the duplicated raw entries, stop and report: that is a store defect, not a test to adjust.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/editor/utils/init-store-sheet.test.ts src/content src/sheet-store`
Expected: PASS.

- [ ] **Step 5: Update docs and report ready**

Message: `fix(sheet-store): let two seeds of a new sheet converge on one tab`

---

### Task 4: Import into a mounted editor

**Files:**
- Create: `src/editor/utils/import-target.ts`
- Modify: `src/editor/contexts/editor-context.tsx` (`setSheetEditorRef`), `src/editor/utils/csv-import.tsx`, `src/editor/hooks/use-xlsx-import-impl.tsx`, `src/sheet-store/store.ts` and `types.ts` (expose `readOnly`), `src/sheet-binding/binding.ts`, `src/editor/utils/custom-toolbar-item.tsx`, `src/editor/components/import-button-ui.tsx`, `src/editor/hooks/use-homepage-redirect.tsx`
- Test: `src/editor/utils/import-target.test.ts`, `src/editor/utils/csv-store-import.test.ts`

**Interfaces:**
- Produces:
  - `registerStoreBinding(handle: object, read: () => SheetBinding | null): void` (WeakMap; not on the public handle type)
  - `importTarget(args: { handle: object | null | undefined; explicit?: SheetBinding | null; doc: Y.Doc; dsheetId: string }): { kind: 'store'; binding: SheetBinding } | { kind: 'v1' }`
  - Throws `Error('dsheet import: the sheet cannot be written now')` when the doc's format is above 1 and there is no writable binding.
  - `SheetStore.readOnly: boolean`; `SheetBinding.readOnly: boolean`

- [ ] **Step 1: Write the failing tests**

```ts
const refused = 'dsheet import: the sheet cannot be written now';
it('uses the binding registered on the handle', () => {});
it('prefers an explicit binding', () => {});
it('is v1 for a v1 doc with no binding', () => {});
it.each([
  ['v2 not loaded yet', 2, null],
  ['read-only binding', 2, readOnlyBinding],
  ['newer format', 3, null],
])('refuses: %s', (_n, format, binding) => {
  expect(() => importTarget(...)).toThrow(refused);
});
it('handleCSVUpload without options writes a v2 sheet through the handle', async () => {
  // bound engine, workbook ref registered; stub FileReader if Node lacks it; the new tab holds the CSV values
});
it('handleCSVUpload rejects, and leaves the doc alone, when it cannot write', async () => {
  // state vector unchanged
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/editor/utils/import-target.test.ts src/editor/utils/csv-store-import.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Both importers call `importTarget` where they read `storeBinding` today; the `isFormatLocked` early returns are replaced by it. `runXlsxFileUpload` checks before parsing. In `setSheetEditorRef`, register with a ref that holds the current `sheetStoreState`. Each of the three in-editor callers catches the rejection and shows an error toast titled `Import failed`; `handleCSVUpload` and the XLSX runner stay free of new UI.

- [ ] **Step 4: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `fix(import): write v2 sheets through the editor handle and report refusals`

---

### Task 5: `importSpreadsheetFile` with `format: 2`

**Files:**
- Create: `src/editor/utils/v2-import.ts`
- Modify: `src/sheet-store/v1/import.ts`, `src/sheet-binding/binding.ts` (`importSheets` uses `planImport`), `src/editor/utils/spreadsheet-import.ts`
- Test: `src/sheet-store/v1/import-plan.test.ts`, `src/editor/utils/spreadsheet-import-v2.test.ts`

**Interfaces:**
- Produces:
  - `planImport(sheets: Plain[], options: { existing: TabId[]; deleted: Iterable<TabId>; existingNames: Array<[string, unknown]>; replace: boolean; names?: Plain[] }): { tabs: TabId[]; commands: Command[]; results: Array<[TabId, ReturnType<typeof v2TabCommands>['results']]> }`, behaviour moved unchanged out of `SheetBinding.importSheets`; the `formula-roundtrip` event stays in the binding.
  - `buildV2Content(dsheetId: string, sheets: Plain[], names: Plain[]): Uint8Array`: `initSheet(doc, dsheetId, [])`, `createSheetStore`, `apply`, `writeResults`.
  - `ImportSpreadsheetFileOptions.format?: 1 | 2`

- [ ] **Step 1: Write the failing tests**

```ts
// vi.mock('@fileverse/ui', ...) as in xlsx-build.test.ts
it('returns a clean v2 doc', async () => {
  // format: 2 -> meta.format 2; doc has no array under dsheetId; every tab id length <= 16;
  // no deleted tabs; inspectDsheetContent: one root, format 2, hasContent true
});
it('keeps what the v1 import keeps', async () => {
  // XLSX fixture = exportContentToXLSXBytes(richV1(), RICH_ROOT)
  // dumpXlsx(exportContentToXLSXBytes(import format 1)) equals dumpXlsx(exportContentToXLSXBytes(import format 2))
});
it('imports a CSV as v2', async () => { /* values, a link, title */ });
it('defaults to v1', async () => { /* no format: array present, no meta */ });
it('rejects a file with no sheets', async () => { /* 'No sheets were imported' */ });
```

`planImport` tests: replace deletes every existing tab and name; merge keeps them and skips a duplicate name case-insensitively; a colliding name ID gets a new one; no sheets yields no commands.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/sheet-store/v1/import-plan.test.ts src/editor/utils/spreadsheet-import-v2.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

For format 2 pass the existing parsers a collector as `storeBinding`: an object with `importSheets` (keeps sheets and names, returns `[]`) and `idle` (resolves). The CSV and XLSX pipelines are not edited for this. The collector bypasses `importTarget` as an explicit binding; give it `readOnly: false`.

A difference in the "keeps what the v1 import keeps" test is fixed, or ledgered with the field and what a person sees; stop and report if values or formulas differ.

- [ ] **Step 4: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(import): build v2 sheet bytes from a spreadsheet file`

---

### Task 6: Snapshot flush and host notes 3 and 6

**Files:**
- Create: `src/editor/utils/snapshot-flush.ts`
- Modify: `src/editor/contexts/editor-context.tsx`, `src/sheet-binding/binding.ts`, `src/editor/utils/legacy-on-change.ts`, `src/editor/types.ts`
- Test: `src/editor/utils/snapshot-flush.test.ts`, `src/sheet-binding/event-guard.test.ts`, `src/editor/utils/legacy-on-change.test.ts`

**Interfaces:**
- Produces:
  - `flushedSnapshot<T>(binding: Pick<SheetBinding, 'flush'> | null | undefined, take: () => T): T`
  - `legacyStoreData(onWarn: (message: string) => void): () => { data: [] }`, warning once per editor and only when `process.env.NODE_ENV !== 'production'` (a Vite library build leaves that check for the host's bundler; trial build on 2026-12-03 without the repo config), text: `dsheet: onChange reports no sheet data for a v2 sheet; use onContentUpdate or onContentChange`

- [ ] **Step 1: Write the failing tests**

```ts
it('includes a committed edit that was not flushed yet', async () => {
  // bound pair: a.hold(recipe) without calling the returned send;
  // flushedSnapshot(a.binding, () => snapshotDsheetDocument('x', a.doc)) decodes to a doc whose store holds the value
});
it('takes the snapshot without a binding', () => {});
it('keeps sending edits when the host event handler throws', async () => {
  // SheetBinding with an onEvent that throws; force a 'store-warning' (read an invalid command), then edit; the store holds the edit
});
it('reports empty data for a v2 sheet and warns once', () => {});
it('does not warn in production', () => { /* vi.stubEnv('NODE_ENV', 'production') */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/editor/utils/snapshot-flush.test.ts src/sheet-binding/event-guard.test.ts src/editor/utils/legacy-on-change.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `editorStateRef.getContentSnapshot` is `flushedSnapshot(bindingRef.current, getContentSnapshot)`. Keep its identity stable.
- `SheetBinding` wraps `onEvent` in the constructor in a `try/catch` that discards the error.
- After `npm run build`, `grep -l 'process.env.NODE_ENV' dist/*.js` must list the chunk holding the warning. If it does not, stop and report.
- The legacy `onChange` builder in the context returns `legacyStoreData` in store mode and does not read the v1 array.
- Doc comments in `types.ts`: `onChange` is unsupported for v2 sheets; writes of formula results alone do not fire `onContentUpdate` `[confirm against watchUserEdits before writing]`; a snapshot can miss formula results still waiting to be written.

- [ ] **Step 4: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `fix(editor): flush before a snapshot and keep host errors out of the store queue`

---

### Task 7: Store-mode CSV and JSON export, close the slice

**Files:**
- Test: `src/editor/utils/store-export.test.ts`
- Modify: `docs/ysheetstore-progress.md`, `docs/ysheetstore-manual-qa.md`, `docs/ysheetstore-context.md` (status line)

**Interfaces:**
- Consumes: `bindEngine` / `makeBoundPair`, `workbookApi` (`editor/testing/store-editor.ts`).

- [ ] **Step 1: Write the tests**

```ts
// mock @fileverse/ui; stub document, URL and Blob capture
it('exports the active v2 sheet to CSV', async () => { /* values, a formula's result, a date shown as typed; a deleted row is absent */ });
it('exports every v2 sheet to JSON with celldata and no data', async () => {});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/editor/utils/store-export.test.ts`
Expected: PASS, since the spec plans no code change. A failure is a finding: stop and report it before changing an exporter.

- [ ] **Step 3: Full run and build**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json && npm run build`
Expected: all pass, tsc clean, build succeeds.

- [ ] **Step 4: Update docs and report ready**

QA section "TEC-3427 slice 3": prop off opens v2; v2 arriving after mount over collaboration is editable and shows data blocks without reload; CSV and XLSX import from the toolbar into v2; import into a read-only v2 sheet shows the error; export CSV and JSON.

Message: `test(export): cover CSV and JSON export of v2 sheets`

---

## Open, not in this plan

- The mounted editor's XLSX export may drop number formats for cells held only in `data` `[Inference, from slice 2]`. Check before slice 5.
- `exportContentToXLSX` shows no "Filters are not supported in Export" warning; settle in the host work.
- TEC-3422: with the prop on and IndexedDB failing, a new sheet stays on the skeleton.
- Spec sections 8, 9, 11 (host changes and the ddocs.new gate release) are slices 4 to 6.
