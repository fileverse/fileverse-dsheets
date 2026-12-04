# YSheetStore M4 slice 1: `./content` subpath Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A package subpath `@fileverse-dev/dsheet/content` that inspects, merges and re-roots sheet bytes for v1 and v2.

**Architecture:** Pure functions in `src/content/`, each building a private `Y.Doc` and destroying it. They use only `sheet-store` (which imports only `yjs`) and the content fingerprint helper, never the engine, the binding or React.

**Tech Stack:** TypeScript, Yjs, js-base64, Vitest, Vite library build.

**Spec:** `docs/superpowers/specs/2026-12-02-ysheetstore-m4-content-api-design.md` (sections 5.1-5.3, 10, 13, 15 item 1)

**Status:** [Unverified] Nothing here has been run. The code facts come from reading `nk/ysheetstore` at `be4fe9e`. The spec is still marked as a draft for Nadeem's review. This slice does not depend on the answers to Q1, Q2, Q4, Q5 or Q6. Q3 (fixed seed IDs) moves its test to slice 3. Q7 (deferred-items list) could affect `package.json`, `vite.config.ts` and `content-change.ts`.

## Global Constraints

- Per-tab types are named `t/<tab>/<name>`, with no root (short layout, 2026-12-02). One sheet per Yjs doc.
- Work in the repo on `nk/ysheetstore`. No worktrees or copies.
- **Never commit or stage.** At the end of each task, report that it is ready and give the commit message.
- Every function is pure over its input: it never writes to a caller's doc and destroys its private doc before returning.
- Input bytes are `Uint8Array` or base64 string. Hosts keep their own `gz1:` envelope handling.
- `yjs` stays external and deduped. The `persistence` entry and the worker graph keep their current build rules.
- `./content` must not import the engine core, the binding or React.
- Map-shaped types are never read as arrays (`getArray` types a decoded root permanently).
- Errors in logs and results carry error names only, never sheet data.
- No change in behaviour for v1 sheets.
- Update `docs/ysheetstore-progress.md` and `docs/ysheetstore-manual-qa.md` before each commit.

## Review Focus

1. A host passes the still-compressed `gz1:` string: the answer is `invalid`, never `empty`.
2. Truncated or non-Yjs bytes that are valid base64: `invalid` from all three functions, no throw.
3. Content holding only comment anchors or defined names: `empty`, and no map is read as an array.
4. Two roots where one name is a prefix of the other (`abc`, `abc2`): moving `abc` takes nothing from `abc2`.
5. A name under `R/` or `t/<tab>/` that this package does not know: move refuses (`unsupported-format`) instead of dropping it silently. This is stricter than the spec, which does not cover the case.

## File Structure

| File | Responsibility |
| -- | -- |
| `src/content.ts` | Entry: re-exports only |
| `src/content/decode.ts` | Bytes or base64 into a private doc |
| `src/content/has-content.ts` | `computeHasContent`, moved from `editor/utils/content-change.ts` |
| `src/content/inspect.ts` | Root discovery and `inspectDsheetContent` |
| `src/content/merge.ts` | `mergeDsheetUpdates` |
| `src/content/move.ts` | `moveDsheetToRoot` |
| `src/content/testing/fixtures.ts` | v1, v2, migrated and format-3 bytes |
| `docs/perf/bench/content-bench.ts` | Timing of inspect on a 104,000-cell sheet |

---

### Task 1: Fixtures, decode and `inspectDsheetContent`

**Files:**
- Create: `src/content.ts`, `src/content/decode.ts`, `src/content/has-content.ts`, `src/content/inspect.ts`, `src/content/testing/fixtures.ts`
- Modify: `src/editor/utils/content-change.ts` (remove `computeHasContent` and `hasAnyEntry`, re-export from `../../content/has-content`)
- Test: `src/content/inspect.test.ts`

**Interfaces:**
- Consumes: `readStoreFormat`, `storeHasContent`, `initSheet`, `createSheetStore` from `sheet-store/store`; `migrateV1` from `sheet-store/v1/migrate`; `v1SheetMap`, `V1_ROOT` from `sheet-store/v1/testing-v1`.
- Produces:
  - `type DsheetContent = Uint8Array | string`
  - `decodeDsheet(content: DsheetContent): Y.Doc | null` (caller destroys; `null` for bad base64 or a bad update)
  - `computeHasContent(doc: Y.Doc, dsheetId: string): boolean` (unchanged behaviour)
  - `findRoots(doc: Y.Doc): DsheetRootInfo[]`, sorted by `root`
  - `inspectDsheetContent(content: DsheetContent): DsheetInspection`, types exactly as in spec 5.1
  - Fixtures, each returning `Uint8Array` under root `V1_ROOT`: `emptyDocBytes()`, `freshV1()`, `filledV1()` (one cell, one comment anchor, one defined name), `freshV2()`, `filledV2()` (one cell set through the store), `migrated()` (`filledV1` after `migrateV1`), `format3()`, `mapsOnly()`

- [ ] **Step 1: Write the fixtures and the failing test**

```ts
const roots = (b: Uint8Array | string) => inspectDsheetContent(b);
const one = (hasContent: boolean | null, format: number) => ({
  status: 'ok', roots: [{ root: V1_ROOT, format, hasContent }],
});

it('rejects what is not a Yjs update', () => {
  for (const bad of ['', 'not base64!', 'gz1:H4sIAAAA', 'bm90LXlqcw==', filledV2().slice(0, 40)])
    expect(roots(bad)).toEqual({ status: 'invalid' });
});
it('reports a doc with no sheet as empty', () => {
  expect(roots(emptyDocBytes())).toEqual({ status: 'empty' });
  expect(roots(mapsOnly())).toEqual({ status: 'empty' });
});
it('v1', () => {
  expect(roots(freshV1())).toEqual(one(false, 1));
  expect(roots(filledV1())).toEqual(one(true, 1));
});
it('v2', () => {
  expect(roots(freshV2())).toEqual(one(false, 2));
  expect(roots(filledV2())).toEqual(one(true, 2));
});
it('a migrated sheet is one v2 root', () => {
  expect(roots(migrated())).toEqual(one(true, 2));
});
it('does not judge a newer format', () => {
  expect(roots(format3())).toEqual(one(null, 3));
});
it('accepts base64 and bytes alike', () => {
  expect(roots(fromUint8Array(filledV2()))).toEqual(roots(filledV2()));
});
it('lists two roots, keeping prefix names apart', () => { /* v1 arrays 'abc2' and 'abc' */
  expect(inspected.roots.map((r) => r.root)).toEqual(['abc', 'abc2']);
});
it('keeps a root id that contains ":"', () => { /* v2 under 'a:b' */
  expect(inspected.roots).toEqual([{ root: 'a:b', format: 2, hasContent: false }]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/content/inspect.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`findRoots` follows spec 5.1: first take every map-shaped type named `R/meta` whose `format` is a number above 1; its members are `R`, `R:*`, `R/*` and every `t/*`. Two such roots make the content `invalid` (add the test `reports two v2 sheets in one doc as invalid`). Then take every remaining array-shaped type with length above 0. Map-shaped means `_map.size > 0 && _start === null`. `hasContent` is `null` when `format > 2`. `decodeDsheet` checks base64 with `isValid` from `js-base64` and wraps `Y.applyUpdate` in try/catch.

If `'bm90LXlqcw=='` or the truncated update applies without throwing, report it and decide the rule before going on. Do not drop the assertion.

- [ ] **Step 4: Run the new test, the moved function's tests, and the typecheck**

Run: `npx vitest run src/content src/editor/utils/content-change.test.ts && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(content): inspect v1 and v2 sheet bytes`

---

### Task 2: `mergeDsheetUpdates`

**Files:**
- Create: `src/content/merge.ts`
- Modify: `src/content.ts`
- Test: `src/content/merge.test.ts`

**Interfaces:**
- Consumes: `DsheetContent`, `decodeDsheet`; `fingerprintFromDocument` from `editor/utils/content-fingerprint`.
- Produces: `mergeDsheetUpdates(updates: DsheetContent[]): { status: 'ok' | 'invalid'; content: string | null; stateVector: string | null; fingerprint: string | null }`

- [ ] **Step 1: Write the failing test**

```ts
const invalid = { status: 'invalid', content: null, stateVector: null, fingerprint: null };

it('holds what Y.mergeUpdates holds', () => {
  // a = filledV2(); b = a plus a second cell written through the store
  const out = mergeDsheetUpdates([a, fromUint8Array(b)]);
  expect(out.status).toBe('ok');
  expect(jsonOf(toUint8Array(out.content!))).toEqual(jsonOf(Y.mergeUpdates([a, b])));
  expect(out.fingerprint).toBe(fingerprintFromUpdate(toUint8Array(out.content!)));
  expect(out.stateVector).toBe(getDsheetStateVector(out.content!));
});
it('returns no partial merge when one member is bad', () => {
  expect(mergeDsheetUpdates([filledV2(), 'bm90LXlqcw=='])).toEqual(invalid);
});
it('is invalid for an empty list', () => {
  expect(mergeDsheetUpdates([])).toEqual(invalid);
});
it('leaves its inputs alone', () => { /* input bytes equal a copy taken before */ });
```

`jsonOf` decodes into a doc and returns `{ name: type.toJSON() }`, typing each share by its shape. Put it in `testing/fixtures.ts`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/content/merge.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

Apply every update to one doc, so the original structs are kept. Any decode or apply failure returns `invalid`. No migration, no repair.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/content`
Expected: PASS.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(content): merge sheet updates without host-built docs`

---

### Task 3: `moveDsheetToRoot`

**Added 2026-12-02:** content for which `isComplete` (from `decode.ts`) is false returns `invalid`. Test it with `withoutBase()` from the fixtures.

**Files:**
- Create: `src/content/move.ts`
- Modify: `src/content.ts`
- Test: `src/content/move.test.ts`

**Interfaces:**
- Consumes: `decodeDsheet`, `findRoots`; `WORKBOOK_MAPS`, `WORKBOOK_ARRAYS`, `TAB_MAPS`, `TAB_ARRAYS`, `parseTypeName`, `workbookTypeName` from `sheet-store/layout`; `watchV1Inbox` (test only).
- Produces: `moveDsheetToRoot(content: DsheetContent, from: string, to: string): { ok: true; content: string } | { ok: false; reason: 'empty' | 'invalid' | 'no-such-root' | 'unsupported-format' }`

- [ ] **Step 1: Write the failing test**

```ts
it('moves a v1 array and its siblings, dropping comment anchors', () => {
  // names after: ['sheet', 'sheet:definedNames']; array and names toJSON equal the source
});
it('moves every v2 type but comment anchors, keeping IDs', () => {
  // for each `${V1_ROOT}/x` except commentAnchors: `sheet/x` toJSON equals the source
  // every `t/...` type keeps its name and toJSON
  // createSheetStore(movedDoc, 'sheet', { getFingerprint: () => '' }) opens
});
it('moves only the v2 side of a migrated sheet', () => {
  expect(names.every((n) => n.startsWith('sheet/') || n.startsWith('t/'))).toBe(true);
  expect(metaKeys.filter((k) => k.startsWith('v1'))).toEqual([]);
  expect(names).not.toContain('sheet/v1Handled');
  const before = Y.encodeStateAsUpdate(movedDoc);
  const skips: unknown[] = [];
  watchV1Inbox(movedDoc, 'sheet', { onSkip: (s) => skips.push(s) })();
  expect(Y.encodeStateAsUpdate(movedDoc)).toEqual(before);
  expect(skips).toEqual([]);
});
it('keeps hasContent', () => { /* for freshV1, filledV1, freshV2, filledV2, migrated */ });
it('reports why it cannot move', () => {
  expect(moveDsheetToRoot('bm90LXlqcw==', V1_ROOT, 'sheet')).toEqual({ ok: false, reason: 'invalid' });
  expect(moveDsheetToRoot(emptyDocBytes(), V1_ROOT, 'sheet')).toEqual({ ok: false, reason: 'empty' });
  expect(moveDsheetToRoot(filledV2(), 'other', 'sheet')).toEqual({ ok: false, reason: 'no-such-root' });
  expect(moveDsheetToRoot(format3(), V1_ROOT, 'sheet')).toEqual({ ok: false, reason: 'unsupported-format' });
});
it('takes nothing from a root whose name extends the source', () => { /* 'abc' and 'abc2' */ });
it('refuses a v2 type it does not know', () => {
  // filledV2 plus doc.getMap(`${V1_ROOT}/future`).set('k', 1)
  expect(result).toEqual({ ok: false, reason: 'unsupported-format' });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/content/move.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

- **v1:** insert the cloned array into `to` (`value instanceof Y.AbstractType ? value.clone() : value`), then copy each `from:*` sibling except `from:commentAnchors` by its shape, in one transaction. This matches ddocs.new `utils/workspace-transfer/sheet-root.ts`.
- **v2:** `from/*` types are renamed to `to/*`; `t/*` types are copied under the same names. Pick array or map from the layout constants, never from contents. Skip `commentAnchors` and `v1Handled`. Copy `meta` without keys starting with `v1`. Any other unknown name returns `unsupported-format`.
- The result is a new doc with new history. Say so in the function's doc comment: use it only for a new file, never merge it back.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/content && npx tsc --noEmit -p tsconfig.json`
Expected: PASS, tsc clean.

- [ ] **Step 5: Update docs and report ready**

Message: `feat(content): move v1 and v2 sheet bytes to a new root`

---

### Task 4: Publish the entry, then measure

**Files:**
- Modify: `package.json` (`exports["./content"]`, same shape as `./persistence`), `vite.config.ts` (`build.lib.entry.content`)
- Create: `docs/perf/bench/content-bench.ts`
- Test: `src/content/entry-graph.test.ts`

**Interfaces:**
- Produces: `dist/content.js`, `dist/content.d.ts`. `src/content.ts` exports `inspectDsheetContent`, `mergeDsheetUpdates`, `moveDsheetToRoot` and the types `DsheetContent`, `DsheetInspection`, `DsheetRootInfo`.

- [ ] **Step 1: Write the boundary test**

`// @vitest-environment node`. Run Vite `build` with `configFile: false`, `write: false`, entry `src/content.ts`, externals `yjs`, `/^yjs\//`, `lodash`, `immer`. Collect every chunk's module ids.

```ts
expect(ids.filter((id) => /\/sheet-engine\/|\/sheet-binding\/|node_modules\/react/.test(id))).toEqual([]);
```

- [ ] **Step 2: Run it**

Run: `npx vitest run src/content/entry-graph.test.ts`
Expected: PASS. Check that it can fail by importing `../sheet-binding/binding` in `content.ts` once, then remove the import.

- [ ] **Step 3: Add the entry and export, then build**

Run: `npm run build`
Expected: succeeds; `ls dist/content.js dist/content.d.ts` lists both. Record the minified and gzip size of `content.js` plus the chunks it imports (spec estimate for a stand-in: 67.6 kB / 19.3 kB).

- [ ] **Step 4: Write and run the bench**

4,000 rows by 26 columns, v1 and v2 bytes. Time `inspectDsheetContent` against the ddocs.new method (apply the update, `toJSON` every array root), five runs each, median. State in the output that dsheets.new's current check is a length test and is not comparable work.

Run: `npx vite-node docs/perf/bench/content-bench.ts`
Expected: a table of four timings.

- [ ] **Step 5: Full run**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: all pass (1 skipped as before), tsc clean.

- [ ] **Step 6: Update docs and report ready**

Record test counts, entry sizes and timings in `docs/ysheetstore-progress.md`; add a TEC-3427 slice 1 section to `docs/ysheetstore-manual-qa.md` (build, import the subpath from Node, inspect a real exported sheet).

Message: `build(content): publish the ./content subpath`
