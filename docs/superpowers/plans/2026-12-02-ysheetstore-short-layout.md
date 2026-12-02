# YSheetStore short layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-tab v2 types are named `t/<tab>/<name>`, with no root key (TEC-3420).

**Architecture:** Only `tabTypeName` and `parseTypeName` in `sheet-store/layout.ts` change behaviour. Workbook-level types, `meta` included, stay under `<root>/`, so the format gate and every host are untouched.

**Tech Stack:** TypeScript, Yjs, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-ysheetstore-short-layout-design.md`

**Status:** [Unverified] Nothing here has been run. Call sites come from a search of `nk/ysheetstore` at `be4fe9e`.

## Global Constraints

- Work in the repo on `nk/ysheetstore`. No worktrees or copies.
- **Never commit or stage.** At the end of each task, report that it is ready and give the commit message.
- `<dsheetId>/meta` does not move. `meta.format` stays `2`.
- Workbook level (`meta`, `tabs`, `tabOrder`, `deletedTabs`, `names`, `commentAnchors`, `v1Handled`) stays `<dsheetId>/<name>`.
- Per tab (`TAB_MAPS`, `TAB_ARRAYS`) becomes `t/<tab ID>/<name>`.
- No reader for the old names.
- One sheet per Yjs doc.
- `sheet-store` imports only `yjs` and its own files.
- Record before and after bytes per cell, measured by the same test.
- Before Task 1: Nadeem keeps a list of deferred items; ask whether it names `layout.ts` or `v1/`.

## Review Focus

1. A `dsheetId` of `t`, or one starting with `t/`: workbook types are not read as tab types, and the reverse.
2. A `dsheetId` containing `:` or `/`: the sheet opens and edits as before.
3. A tab ID inherited from v1 by migration (any string without `:` or `/`): its types are found under `t/<id>/`.
4. A v2 sheet written with the old names (demo or development data): creating the store does not throw.
5. Two peers where one edits a tab the other has not loaded yet: the change arrives in the batch for that tab.

Lines 3 and 5 are covered by existing tests in `v1/migrate.test.ts` and `batches.test.ts`; confirm they pass unchanged in meaning.

---

### Task 1: Rename per-tab types

**Files:**
- Modify: `src/sheet-store/layout.ts:51-72`
- Modify: `src/sheet-store/store.ts` (lines 180, 204-205, 1082, 1087)
- Modify: `src/sheet-store/v1/migrate.ts` (lines 100-110), `src/sheet-store/v1/inbox.ts` (lines 181-183, 297-299, 518)
- Test: `src/sheet-store/ids.test.ts`, `layout.test.ts`, `layout-size.test.ts`
- Test (names spelled out): `sheet-store/{batches,convergence,format,store}.test.ts`, `sheet-store/v1/{inbox,migrate}.test.ts`, `sheet-binding/binding.test.ts`

**Interfaces:**
- Produces:
  - `tabTypeName(tab: TabId, name: string): string`
  - `parseTypeName(root: string, full: string): ParsedTypeName | null`, signature and type unchanged

- [ ] **Step 1: Record the "before" size**

Add `console.log({ long, short, shortRoot })` to the test in `layout-size.test.ts`.

Run: `npx vitest run src/sheet-store/layout-size.test.ts`
Expected: PASS. For 4,000 cells, `short / 4000` is about 102 and `shortRoot / 4000` about 64. Keep the three numbers.

- [ ] **Step 2: Write the failing tests**

`ids.test.ts`, replacing the type-name cases:

```ts
expect(tabTypeName('T1', 'cells')).toBe('t/T1/cells');
expect(parseTypeName('S', 't/T1/cells')).toEqual({ tab: 'T1', name: 'cells' });
expect(parseTypeName('S', workbookTypeName('S', 'tabOrder'))).toEqual({ tab: null, name: 'tabOrder' });
expect(parseTypeName('S', 'S')).toBeNull();
expect(parseTypeName('S', 'other/meta')).toBeNull();
expect(parseTypeName('S', 'S/t/T1/cells')).not.toMatchObject({ tab: 'T1' });
// a root that looks like the tab prefix
expect(parseTypeName('t', 't/meta')).toEqual({ tab: null, name: 'meta' });
expect(parseTypeName('t', 't/T1/cells')).toEqual({ tab: 'T1', name: 'cells' });
expect(parseTypeName('t/x', 't/x/meta')).toEqual({ tab: null, name: 'meta' });
// a root with separators
expect(parseTypeName('a:b/c', 'a:b/c/names')).toEqual({ tab: null, name: 'names' });
```

`layout.test.ts`, the first test's loop:

```ts
for (const name of a.doc.share.keys()) {
  const tab = /^t\/([^/]+)\/([^/]+)$/.exec(name);
  if (tab) {
    expect(['T', 'U']).toContain(tab[1]);
    expect(perTab.has(tab[2])).toBe(true);
  } else {
    expect(name.startsWith(`${ROOT}/`)).toBe(true);
    expect(workbook.has(name.slice(ROOT.length + 1))).toBe(true);
  }
}
```

`layout.test.ts`, new test `opens a sheet written with the old per-tab names`: build a doc with `ROOT/meta.format = 2`, `ROOT/tabOrder = ['T']` and `ROOT/t/T/rows = ['r0']`; `expect(() => createSheetStore(doc, ROOT, { getFingerprint: () => '' })).not.toThrow()`.

`layout-size.test.ts`, replacing the assertions (same `tab` passed to both):

```ts
const tab = newTabId();
const long = await rawBytes('dsheet-3f2b8c1e-5d4a-4b7e-9c10-6a1d2e3f4a5b', 'c8f28425-aebd-4a01-bcde-4dd1de410bfa');
const short = await rawBytes('dsheet-3f2b8c1e-5d4a-4b7e-9c10-6a1d2e3f4a5b', tab);
const shortRoot = await rawBytes('sheet', tab);
expect(short).toBeLessThan(long);
// cells no longer carry the root; only the few workbook entries do
expect(short - shortRoot).toBeLessThan(1000);
expect(short / (ROWS * COLS)).toBeLessThan(62);
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/sheet-store/ids.test.ts src/sheet-store/layout.test.ts src/sheet-store/layout-size.test.ts`
Expected: FAIL on the new name and size assertions. The old-names test may already pass.

- [ ] **Step 4: Implement**

`tabTypeName` returns `` `t/${tab}/${name}` ``. `parseTypeName` checks the tab form first and accepts it only when `name` is in `TAB_MAPS` or `TAB_ARRAYS`; otherwise it falls back to the `<root>/` workbook form. A workbook result has no `/` requirement beyond the prefix. Drop the root argument at every caller.

- [ ] **Step 5: Update the tests that spell out names**

Replace `` `${ROOT}/t/…` ``, `'sheet1/t/…'` and `` `${V1_ROOT}/t/…` `` with `t/…`, and `tabTypeName(V1_ROOT, …)` with `tabTypeName(…)`. Change names only, no assertions.

- [ ] **Step 6: Run everything**

Run: `npx vitest run --dir src && npx tsc --noEmit -p tsconfig.json`
Expected: all pass (1 skipped as before), tsc clean.

Run: `git grep -nE '\}/t/|sheet1/t/' -- src`
Expected: only the old-names test.

- [ ] **Step 7: Record the "after" size**

Run the size test with the log, note the numbers, then remove the log. The design's estimate is about 58 bytes per cell.

- [ ] **Step 8: Report ready**

Message: `feat(sheet-store): drop the root key from per-tab type names`

---

### Task 2: Smoke run and documents

**Files:**
- Modify: `docs/ysheetstore-progress.md`, `docs/ysheetstore-manual-qa.md`, `docs/ysheetstore-context.md` (layout bullet in section 4, size note in TEC-3420 text)
- Modify: `docs/superpowers/specs/2026-12-02-ysheetstore-m4-content-api-design.md`
- Modify: `docs/superpowers/plans/2026-12-02-ysheetstore-m4-content-subpath.md`

- [ ] **Step 1: Smoke run the demo**

Run the demo (`cd demo && npx vite --port 5173 --strictPort`, or reuse a running server). Open `/?store=1`, open the same address in a second tab. Check: type a value and a formula, add a tab, insert a row, reload. Expected: both tabs show the same content before and after the reload.

- [ ] **Step 2: Progress and QA docs**

Mark TEC-3420 with before and after bytes per cell, test counts and the date. Replace the "TEC-3420 root key (decided 2026-12-01: left to the host)" section with the new decision and a link to the design. Fix the stale "not committed" text for `be4fe9e`. Add the smoke steps to the TEC-3420 QA section, saying which were run.

- [ ] **Step 3: Spec A**

- Section 5.1, rule 1: a v2 root's members are `R`, `R:*`, `R/*` and every `t/*` type. Content with two v2 roots is `invalid`. Host code never names `t/<tab>/…`.
- Section 5.3: workbook types are renamed to the new root; `t/*` types are copied under the same names, arrays `rows` and `cols`, the rest maps.
- Add the gaps found against TEC-3427: `dsheets.new` `utils/rotation/hydrate-and-seed.ts` moves to package functions; the merge call sites in sections 8 and 9 are required, not follow-ups; `mergeEncodedSheetUpdates` keeps the remote body when the local one is corrupt, while `mergeDsheetUpdates` returns `invalid`, so the host must handle that.
- Section 0: mark Q2 and host notes 4 and 5 as departures from TEC-3427 that need Nadeem's yes.

- [ ] **Step 4: Slice 1 plan**

- Task 1: `findRoots` assigns `t/*` to the v2 root; add the test `reports two v2 sheets in one doc as invalid`.
- Task 3: copy `t/*` under the same names; the tests compare `t/...` names, and a migrated sheet's result holds only `sheet/*` and `t/*`.
- Review Focus line 5: unknown names under `R/` or `t/<tab>/`.

- [ ] **Step 5: Report ready**

Message: `docs(sheet-store): record the short per-tab layout`
