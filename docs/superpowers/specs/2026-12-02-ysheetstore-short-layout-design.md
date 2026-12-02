# YSheetStore: short layout for per-tab types (rest of TEC-3420)

- **Date:** 2026-12-02
- **Status:** draft for review (Nadeem). Maitra approved approach B on 2026-12-02. Nothing here is implemented.
- **Code read:** `fileverse-dsheet` `nk/ysheetstore` @ `be4fe9e`; `dsheets.new` `staging` @ `d4f42e6e`
- **Size of work:** small change, in the package only

[Unverified] Some claims below carry `[Inference]` or `[Unverified]`, so treat the document as a whole as partly unverified.

## 0. What to review

1. Approve approach B: per-tab types are named `t/<tab ID>/<name>`, with no root key (section 5).
2. The two departures from ticket wording and the deferred-items question (section 8).

This has to be settled before any v2 sheet reaches a user, and before milestone 4 spec A ([2026-12-02-ysheetstore-m4-content-api-design.md](2026-12-02-ysheetstore-m4-content-api-design.md)), whose sections 5.1 and 5.3 depend on it.

---

## 1. Intent

TEC-3420 asks for short tab IDs and a short root key in store mode before any v2 sheet reaches users, because changing the layout later means a migration. The handoff doc lists it under "Before milestone 4, on this branch". Short tab IDs are in `be4fe9e`. The root is still `dsheetId`. This replaces the 2026-12-01 decision to leave the root to the host.

## 2. Goals, non-goals, anti-goals

- **Goal:** new v2 sheets store cells under short names, whatever `dsheetId` the host passes.
- **Non-goals:** changing keys inside maps, changing v1, shortening IDs of migrated tabs (milestone 5).
- **Anti-goals:** an old client failing to see `format: 2`; a host having to change a prop to get the short layout.

## 3. Constraints

- The format gate on `main` reads `<dsheetId>/meta` (`editor/utils/format-gate.ts`). That name cannot move.
- Top-level types stay (two clients creating the same nested map lose one side).
- TEC-3278 Decision 9, rule 1: every top-level type is workbook-level or sits under exactly one `t/<tab>/`.
- `dsheetId` also names the local database unless the host passes `localStoreId` (`use-editor-sync.tsx`).

## 4. Approaches

Raw update bytes per cell, 200 x 20 cells, tab ID of 13 characters. Measured on 2026-12-02 with a throwaway Yjs script that writes the same names and cell values as `layout-size.test.ts`; it reproduces that test's 102.4 and 64.4. It does not run the store.

| Approach                                                | Cell map name                        | B/cell | 104,000 cells |
| ------------------------------------------------------- | ------------------------------------ | ------ | ------------- |
| today                                                   | `<dsheetId, 43 chars>/t/<tab>/cells` | 102.4  | 10.6 MB       |
| C. host passes a short root                             | `sheet/t/<tab>/cells`                | 64.4   | 6.7 MB        |
| A. `meta` under `dsheetId`, all else under a fixed root | `s/t/<tab>/cells`                    | 60.4   | 6.3 MB        |
| **B. per-tab types carry no root**                      | `t/<tab>/cells`                      | 58.4   | 6.1 MB        |

- **A.** Needs two root names through the store, migration and inbox. Two sheets in one doc would collide on `s/tabOrder` and every other workbook type.
- **B (recommended).** Only per-tab names change. Workbook types, `meta` included, stay where they are. Two sheets in one doc would collide only if they shared a tab ID. Milestone 4 spec A, section 7 (Q3), proposes a fixed ID for the first tab of a new sheet; if that is accepted, every new sheet shares it, and B relies fully on one sheet per doc.
- **C.** No package change. Every host must pass a short root and also pass `localStoreId`, or the local database name changes with it. [Unverified] I did not check what else in dsheets.new depends on the `dsheetId` prop. A host that forgets gets the long layout for good.

The estimate of about 53 bytes in TEC-3420 is not reached by any row above. [Unverified] I do not know what cell content that estimate used.

## 5. Design (approach B)

| Type                                                                                              | Name                            |
| ------------------------------------------------------------------------------------------------- | ------------------------------- |
| Workbook level: `meta`, `tabs`, `tabOrder`, `deletedTabs`, `names`, `commentAnchors`, `v1Handled` | `<dsheetId>/<name>` (unchanged) |
| Per tab: the `TAB_MAPS` and `TAB_ARRAYS`                                                          | `t/<tab ID>/<name>`             |

Code changes:

- `sheet-store/layout.ts`: `tabTypeName(tab, name)` drops the root argument. `parseTypeName(root, full)` returns a tab result for `t/<tab>/<name>` and a workbook result for `<root>/<name>`, otherwise `null`.
- Callers of `tabTypeName`: `store.ts`, `v1/migrate.ts`, `v1/inbox.ts`.
- Tests that spell out `/t/` names.
- `layout-size.test.ts`: assert that the size per cell no longer depends on the root's length.
- `layout.test.ts`: every top-level type is `<root>/<workbook name>` or `t/<tab>/<tab map or array>`.

Unchanged: `meta.format`, `readStoreFormat`, the format gate, `meta.format = 2`, the `dsheetId` prop, hosts.

**Rule this relies on:** one sheet per Yjs doc.

**Existing v2 sheets:** only demo and development sheets exist as far as I know (`main` has no store). After this change they open with empty tabs. No reader for the old names. [Unverified] I did not check whether any build of this branch was given to users.

## 6. One-sheet-per-doc check

- **dsheets.new:** a search of non-test `.ts`/`.tsx` on `staging` found no `getArray` or `getMap` in app code. The places that build a `Y.Doc` merge the local, remote or session copies of one `dsheetId` (`editor-utils.ts`, `use-dsheet-editor.tsx`, `sheet-pre-publish-merge.ts`, `hydrate-and-seed.ts`). The local database is named by `dsheetId`. "Make a copy" is still marked coming soon. [Inference] It keeps one sheet per doc.
- **ddocs.new:** recorded on 2026-12-01 from reading code: one sheet per doc; several roots are treated as an anomaly. Not re-read for this design.
- Neither app was run.

## 7. Effect on milestone 4 spec A

Spec A has been revised for this layout:

- **Root discovery:** a v2 root is still found through `R/meta`. Every `t/*` type belongs to it. Content with two v2 roots is `invalid`.
- **Move:** workbook types are renamed to the new root; `t/*` types are copied under the same names.
- **Unknown names:** the refusal applies to unknown names under `R/` and under `t/<tab>/`.

## 8. For Nadeem

- TEC-3278 says every top-level name is `<root key>/<name>`. Approach B departs from that for per-tab types. Approach A departs from it too.
- TEC-3420 says "short root key". B gives per-tab types no root at all.
- Is `layout.ts` or `v1/` on the deferred-items list?

## 9. Left to the builder

The exact signature of the parsed-name type, and which tests need their names rewritten.
