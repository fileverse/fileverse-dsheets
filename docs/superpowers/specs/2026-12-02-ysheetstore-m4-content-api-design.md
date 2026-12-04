# YSheetStore milestone 4, spec A: package content API

- **Ticket:** TEC-3427 (apps adopt the store), under TEC-3278
- **Date:** 2026-12-02
- **Status:** going ahead as written (Maitra, 2026-12-02), with the recommendations in section 0. Implementation started with slice 1.
- **Revised:** 2026-12-02, for the short per-tab layout ([2026-12-02-ysheetstore-short-layout-design.md](2026-12-02-ysheetstore-short-layout-design.md)) and a comparison with TEC-3427, TEC-3278 and the milestone 3 handoff doc. Review that spec first: sections 5.1 and 5.3 depend on it.
- **Code read:** `fileverse-dsheet` `nk/ysheetstore` @ `be4fe9e`, `dsheets.new` `staging` @ `d4f42e6e`, `ddocs.new` `staging` @ `01131a51`

**How to read the claims.** "Probed" means a throwaway test run on 2026-12-02 showed it. "Code" means it follows from the source at the commits above. `[Inference]`, `[Speculation]` and `[Unverified]` mark everything else. Because some claims carry those labels, treat the document as a whole as partly unverified. The design sections (what we should build) are proposals.

---

## 0. Decisions needed from the reviewer

| #   | Question                                                                                                               | Recommendation                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Q1  | Should store mode follow the sheet's **format**, with the `sheetStore` prop only choosing the format of new sheets?    | Yes (section 6)                                        |
| Q2  | Drop `editorHandle.snapshot()` and extend the existing `editorStateRef.getContentSnapshot()` instead?                  | Yes (section 5.6)                                      |
| Q3  | Give the first tab, rows and columns of a new v2 sheet fixed IDs, so that two devices seeding the same sheet converge? | Yes (section 7)                                        |
| Q4  | For v1 bytes, do hosts keep their current empty-sheet logic and use the new answer only for v2?                        | Yes (section 8)                                        |
| Q5  | Are live-query-by-ID and the 10 MiB write limit part of spec A, or separate tickets that block only "prop on"?         | Separate tickets, listed as rollout gates (section 12) |
| Q6  | Does ddocs.new move to a package with the format gate as its own release before anything else?                         | Yes (section 11)                                       |
| Q7  | Does the deferred-items list (about 80 items) name any file in section 14?                                             | Needs the list                                         |

### Where this spec departs from the tickets

Please accept or reject each one.

| Ticket text                                                                            | This spec                                                                                                                                   | Where   |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Publish goes through `snapshot()`                                                      | No new method. The existing `getContentSnapshot()` flushes the binding first                                                                | 5.6, Q2 |
| Host note 4 (live queries kept by position)                                            | Separate ticket that blocks turning the prop on. Not yet created                                                                            | 12, Q5  |
| Host note 5 (writes over the 10 MiB sync limit)                                        | Same                                                                                                                                        | 12, Q5  |
| Host note 6 (guard the host events)                                                    | A throwing `onSheetStoreEvent` is caught. Results-only writes not firing `onChange` is documented, not changed                              | 6       |
| TEC-3278: code that checks raw sheet updates moves to package functions                | Only the v2 branch of the empty checks moves. The v1 checks stay in the host, so that v1 behaviour cannot change through this swap          | 8, Q4   |
| TEC-3278: exports use `store.snapshot()` or an export call instead of the live `Y.Doc` | Headless export takes bytes. The mounted editor's `handleExportTo*` keeps taking refs, so hosts do not change those calls in this milestone | 5.5, 8  |

---

## 1. Intent

Both apps read, merge, test and export sheet bytes with their own Yjs code that assumes one shape: a `Y.Array` under a root key. A v2 sheet does not have that shape. The package must answer those questions for both formats, so that hosts pass bytes and a root key and never look inside.

This serves TEC-3278 milestone 4 and Decision 9 (apps stop handling raw sheet bodies; nothing assumes another tab is in memory).

### Goals

1. A new package subpath that inspects, reads, merges and re-roots sheet bytes, for v1 and v2.
2. Headless export of a v2 sheet.
3. The editor opens any sheet in the mode its format needs.
4. A migration table for every host call site that depends on the v1 shape.
5. A rollout order in which no deployed client meets a v2 sheet it mishandles.

### Non-goals

- Server changes.
- New user-facing features.
- Migrating existing v1 sheets on open (milestone 5).
- Worker move (milestone 6), v1 clean-up (milestone 7).
- TEC-3421 to TEC-3424 ("before release").

### Anti-goals

- No change in behaviour for v1 sheets in either app.
- No host code that names v2 type layouts (`<root>/…`, `t/<tab>/…`).
- No second definition of "is this sheet empty" for v2.
- No export of the store itself as the host-facing read API.

### Constraints

- `yjs` stays external and deduped.
- The `persistence` entry and the worker graph keep their current build rules (`vite.config.ts`).
- Every change ships with unit tests.
- Any change that affects speed, size or data loss gets before and after numbers measured the same way.

---

## 2. What breaks today with v2 bytes

The results in this section were taken at `be4fe9e`, before the short layout. [Inference] The layout changes type names, not their number or shape, so the failures remain; the character count in 2.2 will differ.

### 2.1 ddocs.new (probed, calling the repo's own functions)

Input: a fresh v2 sheet from `initNewStoreSheet(doc, 'sheet')`.

| Function                              | Result on fresh v2    | Effect `[Inference]`                              |
| ------------------------------------- | --------------------- | ------------------------------------------------- |
| `readSheetRoots`                      | `many`, 3 roots       | Every rule built on it is wrong                   |
| `checkSheetPublishInvariant` (opaque) | `root-mismatch`       | Opaque v2 sheets cannot publish                   |
| `sheetReaderRootKey(…, 'sheet')`      | error                 | The sheet opens read-only                         |
| `moveSheetToRoot`                     | refused, `many-roots` | Workspace import fails                            |
| `hasMeaningfulDSheetContent`          | `true`                | An untouched sheet counts as having content       |
| `buildHeadlessSheetWorkbook`          | throws                | Folder-list export and workspace XLSX export fail |

Input: a **migrated** sheet (v1 array and v2 types under the same root).

| Function                              | Result          | Effect `[Inference]`                                                                                                            |
| ------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `moveSheetToRoot`                     | succeeds        | It copies only the v1 array and its `:` siblings (code), so the moved sheet silently falls back to the pre-migration v1 content |
| `buildHeadlessSheetWorkbook`          | succeeds        | It reads the v1 array (code), so the export is the stale v1 content                                                             |
| `checkSheetPublishInvariant` (opaque) | `root-mismatch` | Cannot publish                                                                                                                  |

The migrated case is not reachable today, because `migrateV1` is not wired into the editor. It becomes reachable at milestone 5. It is the worse failure because nothing reports it.

### 2.2 dsheets.new (code, plus one probed number)

- `isEmptySheetContent` returns `false` for any valid base64 longer than 620 characters. A fresh, untouched v2 sheet is 2,188 characters (probed). So an untouched v2 sheet reads as non-empty in every caller: local load, sheet mirror, publish gate, contract utils, create page.
- For a v2 body of 620 characters or fewer, the function JSON-parses the binary, fails and returns "empty". `[Inference]` No real v2 sheet is that small.
- XLSX export reads defined names from the v1 key (`readDefinedNamesFromYdoc`) when the workbook context has none.

### 2.3 Package

| Item                                    | State (code)                                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Exports                                 | `src/index.ts` exports nothing from `sheet-store` or `sheet-binding`                                                                   |
| `importSpreadsheetFile`                 | Builds a new doc through the v1 path, so it returns v1 bytes                                                                           |
| `handleCSVUpload`                       | In store mode needs `options.storeBinding`; without it a v2 sheet is format locked and the call returns silently. Hosts do not pass it |
| `useXLSXImport`                         | Accepts `storeBinding`; hosts do not pass it and the editor does not expose one                                                        |
| `exportToXLSXBytes` / `handleExportTo*` | Take a workbook and a ydoc; call `ydoc.getArray(root)`                                                                                 |
| Editor mode                             | Follows the `sheetStore` prop. A v2 sheet with the prop off locks read-only                                                            |

---

## 3. Approaches considered

| Approach                                        | Hosts pass     | Trade-off                                                                                                 |
| ----------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| **1. Content API in the package (chosen)**      | bytes and root | Most package work. All format knowledge in one place                                                      |
| 2. Adapter that turns v2 back into the v1 shape | v1-shaped docs | Hosts keep their raw Yjs logic; writes back are lossy or need a reverse converter; contradicts Decision 9 |
| 3. Export the store                             | a `Y.Doc`      | Each host writes its own readers, tied to the store's layout and lifecycle                                |

---

## 4. Shape

```
host code ──bytes, root──> @fileverse-dev/dsheet/content   (inspect, merge, re-root)
                           @fileverse-dev/dsheet/content-read (read sheets, needs engine core)
                           @fileverse-dev/dsheet            (export, import, editor)
                                     │
                           sheet-store  ·  sheet-binding  ·  v1 readers
```

**Why two subpaths.** Measured with a temporary vite library build, minified, with `yjs`, `immer` and `lodash` external:

| Entry                                                                 | Minified | gzip     |
| --------------------------------------------------------------------- | -------- | -------- |
| `createSheetStore`, `migrateV1`, `readStoreFormat`, `storeHasContent` | 67.6 kB  | 19.3 kB  |
| `createSheetStore`, `openV1AsV2`, `SheetBinding`                      | 476.2 kB | 128.5 kB |

Reading sheets needs the engine core. Inspecting and merging do not, and they are called from host startup paths (empty checks, publish gates). Both measurements are of stand-in entries, not the final files; the final sizes must be measured again.

---

## 5. API

All functions are pure over their input: they build a private `Y.Doc`, never write to a caller's doc, and destroy the private doc before returning. Input bytes are `Uint8Array` or base64 string. Hosts keep their own `gz1:` envelope handling and pass decompressed content.

### 5.1 `inspectDsheetContent` (`./content`)

```ts
type DsheetRootInfo = {
  root: string;
  format: number;        // 1, 2, or higher than this package knows
  hasContent: boolean | null; // null when format is unknown to this package
};

type DsheetInspection =
  | { status: 'invalid' }          // not base64 / not a Yjs update / misses its base
  | { status: 'empty' }            // a Yjs update with no sheet in it
  | { status: 'ok'; roots: DsheetRootInfo[] };

inspectDsheetContent(content: Uint8Array | string): DsheetInspection;
```

Rules for finding roots:

1. A root `R` is v2 or later when the map `R/meta` has a numeric `format` above 1. Its members are `R`, every `R:*`, every `R/*` and every `t/*` type (per-tab types carry no root in the short layout). This holds for migrated sheets, which also keep the v1 array. Content with two v2 roots is `invalid`, because their `t/*` types cannot be told apart. So is content with `t/*` types and no v2 root: it is never read as empty or as v1.
2. Otherwise a root `R` is v1 when it is a non-empty array that does not belong to a root found by rule 1. `R:commentAnchors` and `R:definedNames` belong to `R`.
3. Map-shaped types are never read as arrays (the rule `readSheetRoots` already follows, because `getArray` types a decoded root permanently).

`hasContent` uses `computeHasContent` for both formats, so the editor and the hosts agree. Renaming the only tab, a defined name or a comment anchor alone does not count (code: `storeHasContent` looks only at the tab maps, minus results and deleted marks).

### 5.2 `mergeDsheetUpdates` (`./content`)

```ts
mergeDsheetUpdates(updates: Array<Uint8Array | string>): {
  status: 'ok' | 'invalid';
  content: string | null;   // base64 full state
  stateVector: string | null;
  fingerprint: string | null;
};
```

It applies updates to one doc and keeps the original Yjs structs (same rule as `mergeDsheetEncodedContent`). It is format-agnostic. It exists so hosts stop constructing docs for bodies (Decision 9, rule 2). It does not migrate and does not repair. Updates of two different sheets must never be merged: they would share one doc, which the layout does not support.

An invalid member makes the whole call `invalid`. It never returns a partial merge, because a host could publish it.

The same holds for incomplete input (decided 2026-12-02): if a change, delete-only ones included, waits for a base that is in no member, the merge is `invalid`, and `inspectDsheetContent` reports such bytes as `invalid`, never `empty`. The base may come in any member, in any order. This is stricter than `mergeDsheetEncodedContent`, which accepts such updates, so a host that merges them today must handle the refusal.

### 5.3 `moveDsheetToRoot` (`./content`)

```ts
moveDsheetToRoot(content, from: string, to: string):
  | { ok: true; content: string }
  | { ok: false; reason: 'empty' | 'invalid' | 'no-such-root' | 'unsupported-format' };
```

- **v1:** the array and `from:`\* siblings, minus comment anchors. Same result as ddocs `moveSheetToRoot` today.
- **v2:** every `from/*` type except `from/commentAnchors` is renamed to `to/*`. Every `t/*` type is copied under the same name. Types are copied by the store's layout (`tabOrder`, `rows`, `cols` are arrays; the rest are maps), not guessed from their contents. Tab, row and column IDs are kept. A type under `from/` or `t/<tab>/` that the package does not know returns `unsupported-format` instead of being dropped.
- **Order clean-up first** (decided 2026-12-02): before a v2 copy, the store's order clean-up runs on the private source doc. It places rows by the migration records, which the copy drops.
- **Migrated sheets:** only the v2 side moves. The v1 array, the `:` siblings and the migration bookkeeping (`meta.v1StateVector`, `meta.v1Tabs`, `meta.v1MigratedBy:`\*, the inbox's handled record) are all dropped. Copying v1 data and bookkeeping into a doc with new clocks would make the inbox treat old v1 writes as new and replay them over v2 `[Inference from watchV1Inbox's use of the state vector]`.
- The result has new Yjs history. It must only be used for a **new** file, never merged back into the source.
- `hasContent` and the visible content of the result must equal the source's. Test this.

### 5.4 `readDsheetSheets` (`./content-read`)

```ts
readDsheetSheets(content, root: string): Promise<
  | { ok: true; format: 1 | 2; sheets: Sheet[]; definedNames: DefinedName[] }
  | { ok: false; reason: 'empty' | 'invalid' | 'no-such-root' | 'unsupported-format' }
>;
```

- **v2:** open a read-only store on the private doc, load a `SheetBinding` that is never connected, and return its sheets plus its defined names. Probed: this runs in Node with no DOM on a migrated fixture, returns dense `data`, and does not change the doc's encoded size. The binding needs a public method for defined names.
- **v1:** return the stored sheets as ddocs `normalizeSheet` does today (`celldata` object to array, interned data validation expanded) and the names from `root:definedNames`. **Do not** convert v1 through `migrateV1` for this: that would change today's export output for every v1 sheet.
- No recalculation. Formula cells carry the stored results. `[Inference]` Published bytes can hold a formula whose result had not yet been written back. v1 exports stored values too.
- All tabs are loaded. This is the one function that is allowed to read the whole book.

### 5.5 Export and import (main entry)

```ts
exportContentToXLSXBytes(content, root): Promise<Uint8Array>;
exportContentToXLSX(content, root, getTitle?): Promise<void>; // download
importSpreadsheetFile(file, { type, separator, dsheetId, format?: 1 | 2 }); // default 1
```

- Both exporters call `readDsheetSheets` and feed the existing XLSX code, including `definedNames`.
- `xlsx-export-impl`: remove the unused `ydoc.getArray(dsheetId)` call, and read the v1 name key only when the sheet is v1.
- `exportToXLSXBytes(workbookRef, ydocRef, root)` keeps its signature for the mounted editor.
- `importSpreadsheetFile` with `format: 2` returns a clean v2 doc: no v1 array, short tab IDs (`importV1Sheets` rules), all tabs, styles, merges, validation, conditional formats, links and names that the v2 XLSX import keeps today. The builder chooses how to write it.
- CSV and JSON export from the mounted editor read `getAllSheets()`; no change planned. Test them in store mode.

### 5.6 Live snapshot (change from the approach as first presented)

I earlier proposed `editorHandle.snapshot()`. It would duplicate `editorStateRef.getContentSnapshot()`, which already returns `encodedState`, `stateVector` and `fingerprint`, is format-agnostic, and is what ddocs.new calls today. **Proposal: add no new method.**

One change: in store mode `getContentSnapshot()` calls the binding's `flush()` before encoding. `flush` sends only edits whose React updater has already run, so it narrows the gap and does not close it. `[Inference]` Formula results still waiting to be written (a background job, or the delayed repair after a collaborator's change) can be missing from a snapshot. They are recalculated by the next client that opens the sheet `[Unverified]`; confirm before relying on it for published viewers and exports.

`persistence.readDsheetContent` already returns the same fields from IndexedDB and needs no change.

---

## 6. Editor: mode follows format

Today `sheetStore` decides both how new sheets are created and which path opens an existing sheet. A host with the prop off cannot open a v2 sheet; a host with it on opens v1 sheets "as before" but still runs with store-mode wiring (TEC-3427 host note 1: v1 sheets render without data blocks or live queries, and refresh after collaboration sync does nothing).

**Proposed:**

| Doc state                                       | Mode                                                   |
| ----------------------------------------------- | ------------------------------------------------------ |
| `<root>/meta.format` = 2                        | store                                                  |
| format > 2                                      | locked ("This sheet was updated. Reload to continue.") |
| v1 array has sheets                             | v1                                                     |
| holds neither, `isNewSheet`, local store synced | create: v2 if `sheetStore`, else v1                    |
| holds neither, not new                          | undecided: show loading, decide when content arrives   |

- `meta.format` can arrive after mount (portal content, collaboration sync). The editor must then switch from undecided or v1 to store mode by remounting the workbook, not by continuing on v1 wiring.
- Every place that reads the prop (`shouldRenderSheet`, `useEditorSync`, `watchFormatGate`, `useSheetStore`, the new-sheet effect, `STORE_MODE_HOOKS`, `generateSheetId`) reads the resolved mode instead. Only creation reads the prop.
- The supported format for the gate becomes 2 for every client on this package.
- The default workbook is never written into a doc that is not new. This is the current rule and must survive.

### Host notes that land here (TEC-3427)

| Note                                                     | Resolution in spec A                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Mode follows the prop                                 | This section                                                                                                                                                                                                                                                                                |
| 2. `handleCSVUpload` silent no-op                        | The editor handle exposes `getStoreBinding(): StoreBinding \| null` (opaque to hosts), or `handleCSVUpload` and `useXLSXImport` accept the handle and resolve it. Preferred: the second, so hosts never hold a binding. A call that cannot write must report failure, never return silently |
| 3. Legacy `onChange` reports empty `data`                | Document it as unsupported in store mode, and log once in development when a host passes it with a v2 sheet. Hosts save through `onContentUpdate` / `onContentChange`                                                                                                                       |
| 6. Host events                                           | Document that results-only writes do not fire `onChange`. The binding catches errors thrown by `onSheetStoreEvent` so a host bug cannot stop its queue                                                                                                                                      |
| 4. Live queries kept by position                         | Separate ticket, rollout gate (section 12)                                                                                                                                                                                                                                                  |
| 5. 104k-cell tab copy ≈11 MB, over the 10 MiB sync limit | Separate ticket, rollout gate (section 12)                                                                                                                                                                                                                                                  |

Open design point for the builder: whether switching mode needs a new React key or can reuse the existing format-gate path. Acceptance: a sheet that arrives as v2 after mount is editable and shows data blocks, with no reload.

---

## 7. New v2 sheets seeded twice

`initNewStoreSheet` uses random tab, row and column IDs. Probed: two docs seeded separately and then merged show **2 tabs**, and the merge reads as having content. Two devices (or a host seed plus an editor seed) can reach this.

Probed for comparison: two separate migrations of the same v1 content, merged, show **1** visible tab, because entries with the same ID are shown once (the underlying arrays hold both copies).

Under the short layout a fixed first-tab ID gives every new sheet the same `t/<tab>/…` names, so this proposal depends on one sheet per Yjs doc.

**Proposed:** the new-sheet seed uses fixed IDs for the first tab and its 84 rows and 60 columns. IDs must satisfy `isValidTabId` / the axis ID rules and must not collide with generated or migrated IDs. Cost: the duplicate entries stay in the arrays after such a merge.

`[Unverified]` I did not check what two separate v1 seeds do. This proposal does not touch v1.

---

## 8. Host changes: dsheets.new

Rule for empty checks (Q4): call `inspectDsheetContent` first; if the sheet's root is format 2 or higher, use its answer; otherwise run today's code unchanged. The 620-character heuristic exists because of a v1 behaviour, and replacing it for v1 would change publish and load behaviour for sheets that work today.

| Call site                                                                                                                                                                                         | Today                                                                                       | Change                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `components/dsheet-editor/editor-utils.ts` `isEmptySheetContent`                                                                                                                                  | length heuristic, then JSON parse                                                           | v2 branch via `inspectDsheetContent`; unknown higher format counts as **not** empty                                                                                                              |
| same file, `shouldBlockPublishForEmptyContent`, `isStaleEmptyLocalContent`, `portalContentFromDecryptResult`                                                                                      | built on the above                                                                          | inherit; add v2 tests                                                                                                                                                                            |
| `utils/dsheet-body.ts`, `utils/sheet-mirror*.ts`, `utils/file-utils.ts` publish gate, `utils/permission-utils/contract-utils.ts`, `components/create-page/use-create-page.tsx`                    | use the above                                                                               | no logic change; test each with v2                                                                                                                                                               |
| `use-dsheet-editor.tsx` local/remote merge, `utils/sheet-pre-publish-merge.ts`                                                                                                                    | raw Yjs                                                                                     | move to `mergeDsheetUpdates`. **Required:** TEC-3278 names both for milestone 4. Behaviour for v1 must not change, including what each does today with a corrupt local copy                      |
| `components/dsheet-editor/editor-utils.ts` raw `Y.Doc` use (`isEmptyYjsEncodedContent` and the readers of `isEmptySheetContent`)                                                                  | checks bytes itself; TEC-3278 names this file                                               | v2 goes through `inspectDsheetContent` (first row). The v1 checks stay as they are (Q4)                                                                                                          |
| `utils/yjs-delta-merge.ts`                                                                                                                                                                        | raw Yjs                                                                                     | optional; not named by the tickets                                                                                                                                                               |
| `utils/rotation/hydrate-and-seed.ts`                                                                                                                                                              | loads IndexedDB and the old session's updates into its own doc, encodes, seeds the new room | **Required:** build the seed with `persistence.readDsheetContent` and `mergeDsheetUpdates`, passing only the parts that exist. An empty or missing local copy must not turn the result `invalid` |
| `components/navbar/file/file-menu.tsx` import                                                                                                                                                     | `handleCSVUpload` and `useXLSXImport` without a binding                                     | pass the editor handle (section 6, note 2)                                                                                                                                                       |
| same, export                                                                                                                                                                                      | `handleExportTo*` with refs                                                                 | no host change. The exporter takes defined names from the mounted workbook; verify that they are present in a v2 export                                                                          |
| `components/comment-section/utils/cell-comment-marker.ts`                                                                                                                                         | writes `cell.ps` on engine data                                                             | `[Inference]` in store mode the marker is derived from anchors (`ps` is a derived key) and the host write is not stored. Verify; drive markers through `commentsData` only                       |
| `onCellPositionsChanged` handlers                                                                                                                                                                 | present in editor and viewer                                                                | verify they fire correctly in store mode                                                                                                                                                         |
| `window.ydocRef`, `window.currentDataRef`, `window.setForceRenderEditor`; direct `ctx.luckysheetfile` mutation in view/format menus; `use-mini-app.ts` reading `celldata`; `use-subsheet-link.ts` | engine or v1 assumptions                                                                    | audit each in store mode; `use-mini-app.ts` needs `data`, not `celldata`, for v2                                                                                                                 |

---

## 9. Host changes: ddocs.new

`docs/architecture/opaque-document-links.md` section 10 owns the root key rules and must be updated in the same change.

| Call site                                                                                                                                                 | Today                                                                                                                                | Change                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `utils/dsheet-root-key.ts` `readSheetRoots`                                                                                                               | counts non-empty arrays                                                                                                              | build on `inspectDsheetContent().roots`, keeping its return type                                                                                                               |
| `checkSheetPublishInvariant`, `getSheetPublishBlock`, `sheetReaderRootKey`, `isOpaqueSheetNew`, `isSheetRootMismatch`                                     | built on the above                                                                                                                   | opaque v2 passes with exactly one root `sheet`. `isOpaqueSheetNew` stays "no root at all"; an untouched v2 seed is not "new". `[Inference]` Check this against the create flow |
| `assertSheetStoreId`, `sheetWriterRootKey`                                                                                                                | -                                                                                                                                    | no change                                                                                                                                                                      |
| `utils/dsheet-content-utils.ts` `getYjsSheetUpdateData`, `hasMeaningfulDSheetContent` and callers                                                         | every array root counts                                                                                                              | v2 uses `hasContent`; v1 unchanged                                                                                                                                             |
| same file, `mergeEncodedSheetUpdates`                                                                                                                     | merges local and remote; ignores a corrupt local copy and keeps the remote                                                           | **Required:** build on `mergeDsheetUpdates`. That returns `invalid` if any member is bad, so the host must check the local copy first and keep today's behaviour               |
| `components/dsheet/dsheet-page-helpers.ts` `getDSheetEditorPortalContent`, `getDSheetEffectiveIsNewSheet`                                                 | uses the empty check                                                                                                                 | inherit; test v2                                                                                                                                                               |
| `utils/workspace-transfer/sheet-root.ts`                                                                                                                  | copies v1 array and siblings                                                                                                         | replace body with `moveDsheetToRoot`, then the existing publish invariant                                                                                                      |
| `utils/workspace-transfer/import/blank.ts`, `open-zip.ts`, `files.ts`                                                                                     |                                                                                                                                      | use the v2-aware answers; test import of a v2 file                                                                                                                             |
| `utils/workspace-transfer/export/read-file.ts`                                                                                                            | merges and resolves root                                                                                                             | resolve through `inspectDsheetContent`                                                                                                                                         |
| `components/folder-view-page/dsheet-xlsx-export.ts`, `utils/workspace-transfer/dsheet-xlsx.ts`, `folder-document-list.tsx`                                | fake workbook over `getArray`                                                                                                        | call `exportContentToXLSX` / `exportContentToXLSXBytes`; delete the adapter                                                                                                    |
| `md-bulk-upload.tsx`                                                                                                                                      | `importSpreadsheetFile`                                                                                                              | pass `format` from the same switch that sets `sheetStore`                                                                                                                      |
| `components/dsheet/navbar/file/file-menu.tsx`                                                                                                             | `handleCSVUpload` without binding                                                                                                    | pass the editor handle                                                                                                                                                         |
| `hooks/use-workspace-file-comments.tsx`                                                                                                                   | comments keyed by position; ddocs has **no** `onCellPositionsChanged` handler (code: no match in `components`, `hooks`, `utils`)     | `[Inference]` after a row insert in a v2 sheet the marker follows the cell but the host's stored key does not. Add the handler, or confirm the editor needs none               |
| `onchain-sync-provider.tsx`                                                                                                                               | `mergeEncodedSheetUpdates`                                                                                                           | no change of its own; follows the row above                                                                                                                                    |
| `utils/rotation/hydrate-and-seed.ts`                                                                                                                      | applies session updates to its own doc                                                                                               | move to `mergeDsheetUpdates`, as in dsheets.new. TEC-3278 does not list this file; included for consistency                                                                    |
| `utils/workspace-file-publish-adapter.ts`, `utils/workspace-files-view-utils.ts`, `utils/offline-document.ts`, `components/folders/utils/folder-utils.ts` | named as readers in TEC-3278. A search showed package calls (`readDsheetContent`, `deleteDsheetContent`) or snapshot status checks   | [Inference] no change beyond the helpers above. Test each with a v2 sheet                                                                                                      |
| `buildCreateTimeDsheet`, `seedFileRoom`, `readDsheetContent` users                                                                                        | format-agnostic. `buildCreateTimeDsheet` builds a row with no sheet body; `seedFileRoom` seeds the bytes `readDsheetContent` returns | no change                                                                                                                                                                      |

---

## 10. Failure behaviour

| Case                                    | Behaviour                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| Not base64, not a Yjs update, or changes that miss their base          | `invalid`; hosts treat it as they treat corrupt content today, never as empty             |
| Format above what the package knows     | `unsupported-format` / `hasContent: null`; hosts block publish and edits, never overwrite |
| Root not in the content                 | `no-such-root`; no fallback to another root                                               |
| v2 meta present but a tab fails to read | `invalid`, no partial export                                                              |
| Errors in logs and events               | error names only; messages can quote sheet data                                           |

---

## 11. Rollout order

Versions (code): dsheets.new `^4.2.2`, which includes the format gate. ddocs.new `4.1.24-opaque-sheets.1`; a search of its installed `dist` for the gate message found nothing. `[Inference]` ddocs.new has no format gate today.

0. **The short layout lands** before any v2 sheet reaches a user.
1. **ddocs.new moves to a package with the format gate**, and that release is live long enough for old tabs to reload. `[Speculation]` A client without the gate that receives v2 bytes would see an empty v1 array and could write over or beside the sheet.
2. Package release: content subpaths, export and import changes, mode-follows-format. No host turns the prop on.
3. Both hosts adopt the new calls. v1 behaviour must be unchanged; v2 is exercised by tests and by hand in a development build.
4. Both hosts deploy step 3. From here every deployed client opens v2.
5. Gates of section 12 closed. Turn `sheetStore` on (new sheets v2), one host first.

Turning the prop off again stops new v2 sheets. Existing v2 sheets stay v2 and keep opening, because mode follows format. There is no v2 to v1 conversion, so rolling the **package** back below step 2 after step 5 would leave those sheets locked.

---

## 12. Gates before the prop goes on

- TEC-3419 and TEC-3420 closed (both still Backlog in Linear on 2026-12-02), and PR 476 merged.
- Live-query records keyed by row and column IDs, or live-query refresh confirmed off in both apps (ddocs.new passes `enableLiveQuery={false}`; dsheets.new needs a decision).
- A single write that can pass 10 MiB (104k-cell tab copy ≈11 MB) is split or refused with a message.
- TEC-3415 QA results recorded.
- Manual QA of every row in sections 8 and 9 with a v2 sheet.

---

## 13. Verification

**Package unit tests** (new):

- `inspectDsheetContent`: invalid; empty doc; fresh v1; filled v1; fresh v2 (`hasContent: false`); filled v2; migrated; format 3; two roots; two v2 roots (`invalid`); root ids that contain `:` siblings.
- `mergeDsheetUpdates`: equals `Y.mergeUpdates` content; one bad member gives `invalid`; two fixed-ID seeds merge to one tab.
- `moveDsheetToRoot`: v1 output equals today's ddocs result on fixtures; v2 and migrated results read back identical through `readDsheetSheets`; migrated result has no v1 data and the inbox does nothing on it.
- `readDsheetSheets`: v2 equals what a mounted binding loads; input bytes untouched; defined names present.
- Export: XLSX from v2 bytes re-imports with the same values, formulas, merges, styles and names.
- Editor mode: each row of the section 6 table, including format arriving after mount.
- Build: the `./content` entry does not import the engine core (assert on the built file); both entry sizes recorded.

**Hosts:** dsheets.new Playwright unit specs (`tests/unit/unit.*.spec.ts`); ddocs.new vitest. Both get shared v1 and v2 byte fixtures. Every existing v1 test passes unmodified.

**Numbers to record, same method before and after:** package entry sizes; time of `inspectDsheetContent` against today's empty check on a 104k-cell sheet; time and memory of headless XLSX export on the same sheet.

`[Inference]` `inspectDsheetContent` decodes the whole body, as the host helpers do today. If it is called on every keystroke path anywhere, that must be found in step 3.

---

## 14. Package files expected to change

New: `src/content.ts`, `src/content-read.ts`, `src/content/*` (logic and tests). `computeHasContent` may move out of `src/editor/utils/content-change.ts` so that `./content` does not import editor code.
Changed: `package.json` exports, `vite.config.ts` entries, `src/index.ts`, `src/editor/dsheet-editor.tsx`, `src/editor/contexts/editor-context.tsx`, `src/editor/components/editor-workbook.tsx`, `src/editor/hooks/use-editor-sync.tsx`, `src/editor/utils/{init-store-sheet,spreadsheet-import,xlsx-export,xlsx-export-impl,csv-import,format-gate}`, `use-xlsx-import`, `editor/types.ts`, `src/sheet-binding/binding.ts` (public names accessor, event error guard), `src/sheet-store` (fixed seed IDs).

`docs/ysheetstore-progress.md` is updated in each commit.

## 15. Suggested split

0. Short per-tab layout (its own spec).
1. `./content` (inspect, merge, move) with fixtures.
2. `./content-read` and headless export.
3. Mode follows format, seed IDs, import paths, snapshot flush.
4. ddocs.new gate upgrade (can start first; it needs nothing above).
5. dsheets.new adoption.
6. ddocs.new adoption.

## 16. Left to the builder

File layout under `src/content`, how the v2 import writes its doc, the mode-switch mechanism, the shape of the handle argument to the import functions, fixture generation.

## 17. Not checked

- Open pull requests 476, 489 and 490: state not verified.
- Whether either app opens sheets created by the other.
- ddocs.new branches other than `staging`.
- Browser behaviour: nothing in this spec was run in a browser.
