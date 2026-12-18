# Parity coverage gap: existing e2e cases vs the new parity doc

Compared: `docs/parity/gsheets-parity.md` + `docs/parity/test-cases.md` (branch `nk/ysheetstore-e2e`, commit 8fb9d1d) against the cases in `e2e/parity/cases/*.ts` on the same branch. Read only; nothing was run.

Mapping from old case to new ID is by reading titles and steps. **[Inference]** where marked "~".

## 0. Things to settle before writing cases

1. **Where the work lives. DECIDED (owner): `e2e/gsheets/` means the plumbing** (login, API, UI helpers, read). It is the capture side only. Cases stay in `e2e/parity/cases/`. None of it is on `main`; it is only on `nk/ysheetstore-e2e`.
2. **ID scheme.** Doc: `area.subject.case` (`entry.number.type-samples`). Code: `NUM-01`, `PCT-03`, `PST-07`. No mapping table exists. Needed, or scoring (doc 6.5) cannot join cases to catalog features.
3. **Locale. DECIDED (owner): `en_GB`.** Doc 6.3 says `en_US` and must be changed to `en_GB`. Cases that assume US order (`1/2/2026`, `2/29/2025`, `12/31/9999` in the date pool) must be re-read as UK order. Pools in test-cases 0.2 need a pass for this.
4. **Doc is stale in places.** Header says "Stage: design, not yet approved. No harness code exists" and "Code researched: main at 64a7be1". Harness exists with ~36 cases. Doc also says capture is API-only; harness drives Google UI in Chrome too.
5. **Doc workflow vs harness.** Doc 6.10: run both, decide correct behaviour, then write unit tests. Harness rule 5 says "write the test first". Reconcile.
6. **Scoring is absent.** Doc 6.5 (Coverage, Tested, Fidelity, Interaction; priorities P0-P2; `coverage` marks per feature) has no code. Harness reports SAME/NEW/classified differences, not scores.

## 1. Totals

| | Doc | Existing |
|---|---|---|
| Cases | 6060 (910 non-function + 5150 function) | 36 real + 3 harness checks (`ORC-01`, `ORC-02`, `CAL-01`) |
| Operations with any case | 12 | 3 (enter/edit, format, copy/paste), plus fill/move touched inside DATE/CUR |
| Functions | 515 x 10 kinds | 0 dedicated; ~6 incidental formulas |

Existing cases touch roughly **15-20 of the 910** non-function IDs, and only partly (see 3).

## 2. What is covered, mapped to doc IDs

| Existing | Closest doc IDs | Gap vs doc depth |
|---|---|---|
| NUM-01 typed values | `entry.number.type-samples`, `entry.parse.thousands-separator`, `leading-zeros`, `apostrophe-text`, `trailing-dot` (~) | 11 values, not the 12-value pool; no retype-over-self, no Plain/other-type pre-formatted pass |
| NUM-02 text <-> number | `format.number.plain-text`, `general-reset` (~) | few variants |
| NUM-03 large numbers | `entry.parse.over-15-digits`, `float-precision`, `exponent-large` (~) | no `1e15`, `1E-7` |
| NUM-04 alignment | alignment read inside `entry.*` | covered as a read only |
| NUM-05 Number/Plain on filled/empty | `format.number.number-thousands`, `plain-text` | one pattern only |
| NUM-06 wrap/overflow/clip | Cell style variants (wrap) | wrap only; no bold, colour, borders, align |
| PCT-01..05 | `entry.percentage.type-samples`, `format.number.percent`, `percent-zero`, `entry.parse.spaced-percent` (~) | no pool, no 3+ patterns, no dirty starts |
| DEC-01..06 | `format.number.increase-decimals`, `decrease-decimals`, `zero-decimals` | no custom `#,##0.00` / `0.0#` |
| CUR-01..04 | `entry.currency.type-samples`, `format.number.currency`, `currency-rounded`, `entry.parse.currency-space`, `rupee` (~) | no accounting, no `negative-euro-de`, no suffix |
| DATE-01..06 | `entry.date.type-samples`, `impossible-date`, `non-leap-day`, `slash-date`, `format.number.date`; autofill across month end (Autofill variants) | UK only; no ISO, no `12/31/9999`, no time/date-time/duration |
| PST-01..09 | `copy-paste.mode.paste-all`, `paste-values-only`, `paste-tab-separated-text`, `paste-multi-line-quoted-text`, `paste-html-table`, `paste-from-google-sheets`; clipboard payload (no doc ID) | one source fixture; no row/column/cell scopes |

No existing case checks **undo/redo**, which the doc requires for every case that changes cells (doc 6.2.1 rule 7, test-cases "How to read").

## 3. Depth gaps that hit every existing case (doc 6.2.1)

| Rule | Status |
|---|---|
| 1 Whole 12-value pool per type | Not met. 4-14 ad hoc inputs |
| 2 Three or more parameter variants | Partial (some cases) |
| 3 Clean and dirty start (existing format, merge, hidden row, freeze, filter, rule) | Not met. Only "filled vs empty cell" |
| 4 First / middle / last cell, `A1000`, `Z1`, 1000 rows | Not met. All data in `A1:G11` |
| 5 Wrong input (reversed/empty range, wrong type param) | Not met |
| 6 Named fixtures | Not met. Fixtures are inline arrays |
| 7 Stated reads (value, type, shown text, alignment, edit-mode text, style, undo/redo) | Partial. Snapshot compares value/format/alignment; edit text only via `edit`; no undo/redo |

## 4. Missing: base grid (section 1 of test-cases.md)

| Area | Doc cases | Existing | Missing |
|---|---|---|---|
| Enter and edit | 36 | ~5 types partly | time, date-time, duration, boolean, error, empty, hyperlink; pool pass for every type |
| Format | 48 | ~3 types, cell scope only | row, column, range scope; time, date-time, duration, string, boolean, error, empty, hyperlink |
| Conditional format | 20 | 0 | all |
| Formula on each type | 24 | 0 dedicated | all (cell-ref and range-ref per type) |
| Sort | 24 | 0 | all |
| Filter | 24 | 0 | all |
| Data validation | 30 | 0 | all. Doc already predicts number validation fails (commented out) |
| Copy and paste | 48 | PST-01/02 on one fixture | all 12 types x cell/row/column/range |
| Autofill | 20 | DATE-04, CUR/DEC fill only | all types x down/right |
| Find and replace | 22 | 0 | all |
| Insert and delete | 12 | 0 | all, incl. reference shifting |
| Import and export | 24 | 0 | all (xlsx, csv round trip) |

## 5. Missing: variants (section 2), 295 cases

Covered at all: a handful in Typing, Number formats, Copy/paste modes (list in section 2).

Not covered:

- **Typing and type detection (40):** about 30 `entry.parse.*` missing, e.g. `plus-sign`, `parentheses-negative`, `exponent-small`, `surrounding-spaces`, `currency-suffix`, `dash-date`, `three-part-date`, `month-day`, `invalid-time`, `short-time`, `mixed-fraction`, `true-word`, `yes-word`, `lone-equals`, `plus-formula`, `minus-formula`, `broken-formula`, `error-literal`, `na-text`, `multiline`, `email`, `url`, `very-long-text`, `indian-grouping`, `leading-dot`.
- **Number formats (40):** about 33 missing: scientific, accounting, financial, time, date-time, duration, all `custom-*` patterns, negative parentheses, conditional/colour/text sections, fraction, thousands scaling, `invalid-pattern`, `locale-tag`.
- **Cell style (23):** all except wrap.
- **Conditional format rules (31), Validation rules (34), Sort (16), Filter (21), Find and replace (14), Rows/columns/cells (22), Undo and redo (18), Import and export (16):** all missing.
- **Copy, cut, paste (25):** about 19 missing, e.g. paste format-only, formula-only, validation-only, CF-only, column-widths-only, transposed, all-except-borders, cut-paste, overlapping ranges, single-cell onto range, non-multiple size, past sheet edge, other sheet, multiple selection, CSV text, from Excel, image.
- **Autofill (28):** all but the month-end date case.

## 6. Missing: other features (section 3), 128 cases

Sheets (10), Named ranges (8), Notes and comments (7), Links and images (7), Data tools (13), Charts (15), Pivot tables (11), Array behaviour (7), Formula engine behaviour (18), Locale and settings (8), Scale (4). All missing. Charts and pivots are expected to be absent in dSheet (doc section 10), so they score as `none` coverage, but the cases still need to exist.

## 7. Missing: interaction (section 4), 142 cases

Data entry (27), Writing a formula (31), Changing a formula (20), Selection and navigation (24), Menus, mouse and shortcuts (40). The harness has no interaction runner. Doc 6.4 expects keys/clicks and checks of active cell, selection, editor text, popup state. Existing steps cover only `type`, `edit`, `fill`, `move`, `clear`, paste forms.

## 8. Missing: functions (section 5)

515 functions x 10 kinds = 5150 cases. Zero. The doc keeps them out of the overall score. 59 of the sampled 180 names are not in `@fileverse-dev/formulajs`, so those need "missing function" cases that are expected to fail.

## 9. Harness gaps (steps the missing cases need)

Current steps: `type`, `format` (percent, currency, decimal+/-, number, plain, date, clear-format), `wrap`, `fill`, `move`, `clear`, `paste-text`, `clipboard`, `copy`, `paste` (normal/values/edit), `cross-paste`, `edit`.

Needed and absent:

- sort, filter (value and condition), find/replace
- data validation rules, conditional-format rules
- insert/delete row/column, hide, freeze, merge, resize, group
- undo, redo
- paste-special modes beyond values, transpose, cut
- more `format` kinds: time, date-time, duration, scientific, accounting, custom pattern, bold/colour/border/align
- sheet ops (add, rename, duplicate, delete, cross-sheet refs), named ranges, notes/comments, links, images
- xlsx/csv import and export round trip
- keyboard and mouse interaction steps with state reads (selection, active cell, formula-bar text, popup)
- locale and setting changes
- scale (1000 rows) and far-cell positions in the read model

Planned in README but not built: `FML`, `REF`, `INP`, `CF`, `DV`, `FLT`, `SRT`, wave-2 (insert, move, drag, hyperlinks, remove duplicates, cross-tab) and wave-3 (CSV/XLSX).

## 10. Suggested order

1. Settle section 0 (locale, ID scheme, where the work lives, stale header).
2. Add undo/redo step and read; retrofit all 36 cases. Cheapest broad gain.
3. Add the pools and named fixtures (test-cases section 0.2-0.3) and rebuild enter/edit, format and copy/paste to full depth, since those three areas already have steps.
4. Add steps for sort, filter, find/replace, insert/delete, validation, CF. These are the P0 areas with zero coverage.
5. Import/export and sheets.
6. Interaction runner.
7. Functions last.
