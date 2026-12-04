# YSheetStore M4 slice 2: `./content-read` and headless export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read the sheets of v1 or v2 bytes without a mounted editor, and export them to XLSX from bytes alone.

**Architecture:** `readDsheetSheets` builds a private `Y.Doc`. For v2 it opens a read-only store and loads a `SheetBinding` that is never connected; for v1 it returns the stored sheets as ddocs.new reads them today. The XLSX builder moves out of the file that pulls UI toasts, and two new exporters feed it from `readDsheetSheets`.

**Tech Stack:** TypeScript, Yjs, Vitest, exceljs, Vite library build.

**Spec:** `docs/superpowers/specs/2026-12-02-ysheetstore-m4-content-api-design.md` (sections 5.4, 5.5 export part, 10, 13, 15 item 2)

**Status:** [Unverified] Nothing in this plan is built. Probed on 2026-12-02 at `14b5e3d` with throwaway tests, since removed:

- A read-only store plus an unconnected binding loads a migrated fixture in Node and leaves the doc's encoded size unchanged.
- XLSX from that v2 read matched XLSX from the v1 read of the same content (values, formula, bold, fill, hyperlink, merge, column width, row height, dropdown, defined name) **except the number format**: `0%` was lost. The exporter applies `ct.fa` only to `celldata` cells, and the binding returns `data`. Adding `celldata` derived from `data` made every compared field equal.
- A single-chunk build of the store and binding imports in plain Node: 461,919 bytes, 123,127 gzip, with only `immer`, `lodash` and `yjs` external.
- Importing `xlsx-export-impl` in Vitest fails inside `@fileverse/ui` unless that module is mocked.

Conditional formats, images, rich text, borders and filters were not probed.

## Global Constraints

- Work in the repo on `nk/ysheetstore`. No worktrees or copies.
- **Never commit or stage.** At the end of each task, report that it is ready and give the commit message.
- Every function is pure over its input: it never writes to a caller's doc and destroys its private doc before returning.
- Input bytes are `Uint8Array` or base64 string. Hosts keep their own `gz1:` envelope handling.
- v1 reads and v1 exports give the same result as ddocs.new gives today. v1 is **not** converted through `migrateV1`.
- No recalculation. Formula cells carry the stored results.
- A v2 sheet that cannot be read is `invalid`; no partial sheets, no partial export.
- Errors in results and logs carry reasons or error names only, never sheet data.
- `./content` still imports neither the engine, the binding nor React.
- `exportToXLSXBytes`, `handleExportToXLSX` and `handleExportToODS` keep their signatures.
- Not in this slice: `importSpreadsheetFile` `format: 2`, `getContentSnapshot` flush, store-mode CSV and JSON export tests (all slice 3).
- Every change ships with unit tests. Update `docs/ysheetstore-progress.md` and `docs/ysheetstore-manual-qa.md` before each commit.
- Before Task 2: Nadeem keeps a list of deferred items; this slice changes `sheet-binding/binding.ts` and `editor/utils/xlsx-export-impl.tsx`.

## Review Focus

1. A date, percent or currency cell in a v2 sheet: the exported XLSX shows it formatted, not as a bare number.
2. A v2 sheet with a deleted row and a deleted tab: neither appears in the read or the export.
3. A formula whose result was never written back: the formula is exported and nothing is computed.
4. Damaged v2 data: `invalid`, no throw, no partial workbook.
5. Conditional formats, images, rich text and borders in a migrated sheet: the v2 export holds what the v1 export holds.

## File Structure

| File | Responsibility |
| -- | -- |
| `src/content-read.ts` | Entry: re-exports only |
| `src/content/roots.ts` | `listRoots`: which sheets a doc holds, without judging content |
| `src/content/read.ts` | `readDsheetSheets` |
| `src/content/read-v1-sheets.ts` | The stored v1 sheets and names |
| `src/content/testing/rich-fixtures.ts` | One v1 sheet with every exported feature, and its migrated bytes |
| `src/editor/utils/xlsx-build.ts` | `buildWorkbookFile`, moved out of `xlsx-export-impl.tsx`; no UI imports |
| `src/editor/utils/xlsx-export-content.ts` | `exportContentToXLSXBytes`, `exportContentToXLSX` |
| `src/editor/utils/testing/xlsx-dump.ts` | Reads XLSX bytes with exceljs into comparable plain values |
| `docs/perf/bench/content-export-bench.ts` | Time and memory of headless export |

---

### Task 1: Root listing and the v1 read

**Files:**
- Create: `src/content/roots.ts`, `src/content/read.ts`, `src/content/read-v1-sheets.ts`, `src/content-read.ts`, `src/content/testing/rich-fixtures.ts`
- Modify: `src/content/inspect.ts`, `src/content/move.ts`
- Test: `src/content/read.test.ts`

**Interfaces:**
- Consumes: `decodeDsheet`, `isComplete`; `readStoreFormat`; `readDefinedNamesFromYdoc`; `expandSheetDataVerification`.
- Produces:
  - `listRoots(doc: Y.Doc): string[] | null` in `roots.ts`: the root rules now in `findRoots`, sorted, with no `computeHasContent`. `findRoots` and `moveDsheetToRoot` use it.
  - `type DsheetReadFailure = 'empty' | 'invalid' | 'no-such-root' | 'unsupported-format'`
  - `type DsheetRead = { ok: true; format: 1 | 2; sheets: Sheet[]; definedNames: DefinedName[] } | { ok: false; reason: DsheetReadFailure }`
  - `readDsheetSheets(content: DsheetContent, root: string): Promise<DsheetRead>`
  - `richV1(): Uint8Array`, `richMigrated(): Uint8Array`, `RICH_ROOT: string`

`richV1` holds one v1 sheet with: numbers, a percent and a date cell with `ct.fa`, a formula, a formula with no result, bold and fill, a hyperlink, a merge, a column width, a row height, a dropdown stored as an interned `dataVerificationDefs` entry, a checkbox, one conditional format, one image, one rich-text (`inlineStr`) cell, one border, and one defined name.

- [ ] **Step 1: Write the failing test**

```ts
it('returns v1 sheets as stored, with celldata as an array', async () => {
  const out = await readDsheetSheets(filledV1(), V1_ROOT);
  expect(out).toMatchObject({ ok: true, format: 1 });
  // sheets[0].celldata deep-equals [{ r: 0, c: 0, v: { v: 1, m: '1' } }]; sheets[0].data is undefined
  // definedNames deep-equals the stored name with scope 'workbook'
});
it('expands interned data validation', async () => { /* richV1(): the dropdown cell's entry is an object */ });
it.each([
  ['invalid', 'bm90LXlqcw==', V1_ROOT],
  ['invalid', withoutBase().adds, V1_ROOT],
  ['empty', emptyDocBytes(), V1_ROOT],
  ['empty', mapsOnly(), V1_ROOT],
  ['no-such-root', filledV1(), 'other'],
  ['unsupported-format', format3(), V1_ROOT],
])('reports %s', async (reason, content, root) => {
  expect(await readDsheetSheets(content, root)).toEqual({ ok: false, reason });
});
it('is invalid for a v1 entry that is not a sheet', async () => { /* getArray('a').push([1]) */ });
it('leaves its input alone', async () => { /* bytes equal a copy */ });
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/content/read.test.ts`
Expected: FAIL, `readDsheetSheets` is not exported.

- [ ] **Step 3: Implement**

v1 follows ddocs.new `components/folder-view-page/dsheet-xlsx-export.ts` `normalizeSheet`: `Y.Map` and `Y.Array` entries become JSON; an entry that is not a plain object is `invalid`; `celldata` missing becomes `[]`, an array stays, an object becomes its values, anything else is `invalid`. Then `expandSheetDataVerification`. A format 2 root returns `invalid` until Task 2. Any throw returns `invalid`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/content && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean. The `inspect` and `move` tests pass unchanged.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(content): read the sheets of v1 bytes`

---

### Task 2: The v2 read

**Files:**
- Modify: `src/content/read.ts`, `src/sheet-binding/binding.ts`
- Test: `src/content/read-v2.test.ts`

**Interfaces:**
- Consumes: `createSheetStore` (`readOnly: true`), `SheetBinding.load`.
- Produces: `SheetBinding.definedNames(sheets: Sheet[]): DefinedName[]`, the store's names in the positions of `sheets`.

- [ ] **Step 1: Write the failing test**

```ts
it('returns what a mounted binding loads, with the names', async () => {
  // build a binding on a copy of richMigrated() the way read-write tests do; load()
  expect(out.sheets).toEqual(mounted);
  expect(out.definedNames).toEqual([expect.objectContaining({ name: 'Total' })]);
});
it('leaves out a deleted row and a deleted tab', async () => { /* two tabs; store.apply delete both kinds */ });
it('keeps a formula with no stored result uncomputed', async () => { /* the cell has f and no v */ });
it('reads a moved sheet the same as its source', async () => {
  // for filledV1, filledV2, richMigrated: read(move(x, root, 'sheet'), 'sheet') equals read(x, root)
});
it('is invalid for a v2 sheet it cannot read', async () => { /* null merge entries, as in move.test.ts */ });
it('is empty for a v2 sheet with no tab left', async () => { /* format 2, empty tabOrder */ });
it('leaves its input alone', async () => { /* richMigrated() bytes equal a copy taken before */ });
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/content/read-v2.test.ts`
Expected: FAIL, reason `invalid`.

- [ ] **Step 3: Implement**

Construct the binding with `repairDelay` and `selfCheckDelay` returning `null`, call `load`, then `definedNames(sheets)`, then `destroy` the binding and the store. Never call `connect`. If "is invalid for a v2 sheet it cannot read" passes the input through without throwing, find another damaged input that does throw and ledger it.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/content src/sheet-binding && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(content): read the sheets of v2 bytes`

---

### Task 3: Separate the XLSX builder from the editor's export

**Files:**
- Create: `src/editor/utils/xlsx-build.ts`
- Modify: `src/editor/utils/xlsx-export-impl.tsx`
- Test: `src/editor/utils/xlsx-build.test.ts`, `src/editor/utils/testing/xlsx-dump.ts`

**Interfaces:**
- Produces:
  - `type ExportSource = { sheets: Sheet[]; luckysheetfile?: Sheet[]; definedNames: DefinedName[] }`
  - `buildWorkbookFile(source: ExportSource, format: 'xlsx' | 'ods'): Promise<WorkbookFile>`
  - `dumpXlsx(bytes: Uint8Array): Promise<Record<string, unknown>>`: per sheet, every cell's value, number format, font, fill, border and validation; merges, column widths, row heights, conditional formats, image count; defined names.

`xlsx-export-impl.tsx` keeps the filter warning toast, the download and the error toast, and builds an `ExportSource` from the workbook ref. Its names are `ctx.definedNames`; when that is nullish it reads the v1 name key only if `readStoreFormat(ydoc, dsheetId) === 1`, else `[]`. The unused `ydoc.getArray(dsheetId)` call is removed.

- [ ] **Step 1: Write the failing tests**

```ts
// xlsx-build.test.ts, with vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }))
it('does not read the v1 name key of a v2 sheet', async () => {
  // v2 doc with a stray `${root}:definedNames` entry, workbook ref without ctx.definedNames
  expect((await dumpXlsx(bytes)).names).toEqual([]);
});
it('still reads the v1 name key of a v1 sheet', async () => { /* names has 'Total' */ });
it('does not create the sheet array on the live doc', async () => { /* doc.share has no root after export of a doc without one */ });
```

Before moving code, capture `dumpXlsx` of today's `exportToXLSXBytes` on the v1 read of `richV1()` into an inline snapshot; it must be unchanged after the move.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/editor/utils/xlsx-build.test.ts`
Expected: the snapshot test and the v1 name test pass; the v2 name test and the live doc test FAIL.

- [ ] **Step 3: Move the builder**

Move code without rewriting it. `xlsx-build.ts` imports nothing from `@fileverse/ui` or React.

- [ ] **Step 4: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean, snapshot unchanged.

- [ ] **Step 5: Update docs and report ready**

Message: `refactor(export): separate the XLSX builder from the editor's export`

---

### Task 4: Export from bytes

**Files:**
- Create: `src/editor/utils/xlsx-export-content.ts`
- Modify: `src/editor/utils/xlsx-export.tsx` (lazy wrappers), `src/index.ts`
- Test: `src/editor/utils/xlsx-export-content.test.ts`

**Interfaces:**
- Consumes: `readDsheetSheets`, `buildWorkbookFile`, `dumpXlsx`, rich fixtures.
- Produces:
  - `exportContentToXLSXBytes(content: DsheetContent, root: string): Promise<Uint8Array>`
  - `exportContentToXLSX(content: DsheetContent, root: string, getDocumentTitle?: (root: string) => Promise<string>): Promise<void>`
  - Both reject with `Error('dsheet export: <reason>')` when the read fails. Neither shows a toast.

- [ ] **Step 1: Write the failing tests**

```ts
it('exports v1 bytes as ddocs.new does today', async () => {
  // dump(exportContentToXLSXBytes(richV1())) equals dump(exportToXLSXBytes(adapter on the same bytes))
});
it('exports a migrated sheet as its v1 source', async () => {
  expect(await dump(richMigrated())).toEqual(await dump(richV1()));
});
it('keeps number formats of a v2 sheet', async () => { /* the percent cell's numFmt is '0%', the date cell's is its ct.fa */ });
it('exports a formula with no stored result as a formula', async () => {});
it.each([['invalid', 'bm90LXlqcw=='], ['empty', emptyDocBytes()]])('rejects with %s', async (reason, content) => {
  await expect(exportContentToXLSXBytes(content, V1_ROOT)).rejects.toThrow(`dsheet export: ${reason}`);
});
it('downloads under the document title', async () => { /* stub document and URL; anchor.download is 'Report.xlsx' */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/editor/utils/xlsx-export-content.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

For format 2, give the builder each sheet with `celldata` derived from `data` (non-empty cells only), so number formats are written. Do not change what the mounted editor's export receives. Any difference "exports a migrated sheet as its v1 source" shows is either fixed here or ledgered with the field, the reason and what a person sees; stop and report if cell values or formulas differ.

- [ ] **Step 4: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(export): export v1 and v2 sheet bytes to XLSX`

---

### Task 5: Publish the entry, then measure

**Files:**
- Modify: `package.json` (`exports["./content-read"]`), `vite.config.ts` (`build.lib.entry['content-read']`), `src/content/entry-graph.test.ts`
- Create: `docs/perf/bench/content-export-bench.ts`

**Interfaces:**
- Produces: `dist/content-read.js`, `dist/content-read.d.ts`; `src/content-read.ts` exports `readDsheetSheets`, `DsheetRead`, `DsheetReadFailure`.

- [ ] **Step 1: Extend the boundary test**

```ts
it('./content-read imports no React and no editor UI', async () => {
  expect(ids.filter((id) => /\/node_modules\/(react|react-dom|@fileverse\/ui)\/|\/src\/editor\/components\//.test(id))).toEqual([]);
});
```

- [ ] **Step 2: Run it, and check that it can fail**

Run: `npx vitest run src/content/entry-graph.test.ts`
Expected: PASS. Add `export { default } from './editor/dsheet-editor';` to `content-read.ts` once, see the assertion fail, remove it.

- [ ] **Step 3: Build and import**

Record the size of every `dist/*.js` before the change, then run: `npm run build`
Expected: succeeds. From the repo root, `node --input-type=module -e "await import('@fileverse-dev/dsheet/content-read')"` succeeds in plain Node with no DOM. If it fails, find which module needs the DOM before going on. Record `content-read.js` plus the chunks it imports, and the main chunk before and after.

- [ ] **Step 4: Bench**

4,000 rows by 26 columns. Time and peak heap (`process.memoryUsage`) of: today's method (ddocs.new adapter plus `exportToXLSXBytes`) on v1 bytes; `exportContentToXLSXBytes` on v1 bytes and on v2 bytes. Five runs each, median.

Run: `npx vite-node docs/perf/bench/content-export-bench.ts`
Expected: three rows of time and memory. If the export cannot run under vite-node because of `@fileverse/ui`, import `xlsx-build` directly for the "today" row and say so.

- [ ] **Step 5: Full run, docs, report ready**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: all pass (1 skipped as before).

Record numbers in the progress doc. QA section: export a real v2 sheet from bytes in a development build and open the file in a spreadsheet app.

Message: `build(content): publish the ./content-read subpath`

---

## Open, not in this plan

- [Inference] The mounted editor's export applies number formats only to `celldata` cells, so a live sheet whose cells are only in `data` may lose them today, v1 or v2. Not verified in a running editor. Check before slice 5.
- `importSpreadsheetFile` with `format: 2` and the other slice 3 items.
