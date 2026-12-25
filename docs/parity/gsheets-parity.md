# dSheet ↔ Google Sheets parity: goals, rules, design and inventory

This is the single document for this task. A person or an AI agent should be able
to start from here with no other context.

- **Product:** `fileverse-dsheet` (package `@fileverse-dev/dsheet`), a
  spreadsheet web app built as a Google Sheets alternative.
- **Date:** 2026-12-16
- **Code researched:** `main` at `64a7be1`, by reading and searching. Nothing was
  run.
- **Stage:** design, not yet approved. No harness code exists.

The full test case list is in [test-cases.md](test-cases.md).

## 1. How to read this

| Mark | Meaning |
|---|---|
| **Owner** | Said or decided by the owner. Treat as a requirement. |
| **Proposed** | Suggested by the AI assistant. Can be changed. Not a requirement until the owner approves this document. |
| **Unverified** | Not confirmed by running, reading a source or testing. |

## 2. What the owner asked for

**Owner.** All items in this section are requirements.

- A feature parity metric for `fileverse-dsheet` against Google Sheets.
- Tests organised along three dimensions:
  - **Scope:** cell, row, column, range. Sheet and workbook later.
  - **Data type:** number, date, currency, percentage, string, boolean, error
    values, and any others that are needed.
  - **Operation:** enter/edit, format, formula evaluation, sort, filter,
    validate, copy/paste, autofill, find/replace, import/export, and any other
    important, critical ones.
- An exhaustive, structured way to generate tests over those dimensions.
- 80–90% compatibility.
- Cover what the owner cannot think of or does not know about, from basic through
  intermediate to advanced spreadsheet features.
- Check that dSheet has the features Google Sheets has. Features are functions
  and everything else used day to day, such as conditional formatting, data
  validation and filters.
- Where dSheet has a feature, check that the same input gives the same output as
  in Google Sheets.
- Check user interaction: entering data, writing formulas and changing formulas.
- Combine a checklist (A) with behaviour tests (B). See section 5.
- Test case IDs are readable and say what is tested, as in
  `formula.input.f4-cycle`.
- One document holds all goals, rules and requirements.
- **Unit tests per component (added 2026-12-17).** The parity work ends in unit
  tests in the `fileverse-dsheet` repo, so each component has unit tests for its
  parity with Google Sheets. See section 6.10.
- **Depth and variety (added 2026-12-17).** Every test case must be robust: it
  goes deep and uses a wide variety of inputs, not one or two samples. The rules
  are in section 6.2.1. They apply to every case in
  [test-cases.md](test-cases.md) and to every case added later.

The number test-case sample in section 9 has the right shape.

## 3. Goal

**Owner.** For everything people use in a spreadsheet, basic to advanced,
including things the owner does not know about, answer in order:

1. **Presence:** does dSheet have it?
2. **Output:** if it does, does the same input give the same result as Google
   Sheets?
3. **Interaction:** if it does, do data entry, formula writing and formula
   changing behave the same way for the user?

**Owner.** Reach 80–90% compatibility.

**Owner.** Turn every confirmed difference into a unit test for the component
that owns it, so parity stays fixed once reached (section 6.10).

## 4. Rules

### Set by the owner

- Research code from the `main` branch only. The untracked `e2e/` folder and
  other branches are not part of `main`.
- Do fresh research. Do not rely on an assistant's saved memory.
- Never commit any changes.
- Think critically; put accuracy before agreement.
- Never present inferred or guessed content as fact. Label it `[Inference]`,
  `[Speculation]` or `[Unverified]`. If any part of an answer is unverified, label
  the whole answer.
- Ask when information is missing. Do not guess.
- Label claims that use "prevent", "guarantee", "will never", "fixes",
  "eliminates" or "ensures that" unless sourced.

### For building the metric (Proposed)

- The feature list comes from Google's own lists, never only from dSheet's code
  or from memory.
- Every item in those lists maps to an entry or is marked out of scope with a
  reason.
- Expected results come from Google Sheets, not from memory or documentation.
- An untested feature never counts as passing.
- A menu entry or a file existing does not prove a feature works.
- Test data is synthetic. No user data is sent to Google. Credentials are never
  committed.
- **Every case is deep and varied** (owner, section 2). A case with one or two
  sample values, one parameter, or a placeholder setup such as "sample data" is
  not finished. Section 6.2.1 says what finished means.
- Running the metric needs no network and no Google account. Only capturing
  expected results does.

## 5. Approach

| Approach | Trade-off |
|---|---|
| A. Checklist: each feature none / partial / full | Fast and shows gaps, but subjective and goes stale |
| B. Tests comparing behaviour with Google Sheets | Objective and repeatable, but needs capture work and misses UI behaviour |
| C. User journeys | Close to what users feel, but small and manual |

**Owner: A + B.** A answers presence. B answers output and interaction. C is left
out for now.

The overall shape follows browser
[Interop](https://hacks.mozilla.org/2022/03/interop-2022/) scoring: focus areas,
each scored by test pass rate. No standard usage-weighted spreadsheet parity
score was found.

## 6. Design (Proposed)

### 6.1 Catalog

One list of features. Each entry has:

- `id`, for example `sort.range.date`
- `area`: the operation or feature group
- `priority`: P0, P1 or P2, weighted 3, 2 and 1
- tags: scope, data type, operation
- `coverage`: `none`, `partial` or `full`, set by hand
- `outOfScope`: optional, with a reason

Tag values:

- **Scope:** cell, row, column, range. Sheet and workbook later.
- **Data type:** number, date, time, date-time, duration, currency, percentage,
  string, boolean, error, empty, hyperlink. "Formula" is how a value is produced,
  not a data type.
- **Operation:** enter/edit, format, conditional format, formula evaluation, sort,
  filter, validate, copy/paste, autofill, find/replace, insert/delete rows and
  columns, undo/redo, import/export.

The 13 operations are a starting set. The inventory in section 10 adds more.

### 6.2 Test generation

No suite can cover every input. This one considers every **combination** of
operation, data type and scope: each is a case or is marked not applicable with a
reason. A generator writes the inputs; Google Sheets supplies the expected
results. The full grid is 13 × 12 × 4 = 624, pruned to:

| Operation | Data types | Scopes or directions | Base cases |
|---|---|---|---|
| enter/edit | all 12 | cell, plus retype over another type and a pre-formatted cell | 36 |
| format | all 12 | cell, row, column, range | 48 |
| conditional format | 10 (not error, hyperlink) | column, range | 20 |
| formula evaluation | all 12 | cell reference, range reference | 24 |
| sort | all 12 | column, range | 24 |
| filter | all 12 | column, range | 24 |
| validate | 10 (not error, hyperlink) | cell, column, range | 30 |
| copy/paste | all 12 | cell, row, column, range | 48 |
| autofill | 10 (not error, hyperlink) | down, right | 20 |
| find/replace | 11 (not empty) | column, range | 22 |
| insert/delete | references only | row and column, insert and delete, plus structure cases (multiple, cross-sheet, rules, merges, freeze) | 12 |
| import/export | all 12 | xlsx, csv round trip | 24 |
| **Total** | | | **332** |

- **Sample values:** each data type has a fixed **pool of 12 values**: 4 typical,
  3 boundary, 3 awkward and 2 locale or format values. A case puts the whole pool
  in 12 cells, scored per cell. The pools are in section 0.2 of
  [test-cases.md](test-cases.md). Examples:
  - number: `10`, `-1`, `0`, `1e15`, `1E-7`, `12345678901234567890`
  - date: `2024-02-29`, `1/2/2026` (1 Feb), `29/02/2025` (invalid), `31/12/9999`
  - string: `apple`, `" a "`, `007`, `'007`, emoji, a line break, `=x` as text
- **Variants** (paste type, cut or copy, relative or absolute reference, sort
  direction) are combined pairwise, not in full. See
  [NIST SP 800-142](https://nvlpubs.nist.gov/nistpubs/legacy/sp/nistspecialpublication800-142.pdf).
- **Undo/redo:** every case that changes cells also undoes and redoes. No capture
  is needed for this.
- **Hand-written cases:** mixed types in one sort or filter, reference shifting,
  merged cells, locale parsing.
- **Formulas:** generated per function from its argument list and the sample
  values.

#### 6.2.1 Depth and variety (owner requirement)

A case is finished only when it meets all of these. The pools, fixtures and
per-operation variants that implement them are in
[test-cases.md](test-cases.md) section 0.

1. **Pools.** A case for a data type uses that type's whole 12-value pool
   (typical, boundary, awkward, locale or format), not a short list.
2. **Parameter variants.** A case lists at least three variants of its main
   parameter and runs them in order: number format patterns, rule thresholds,
   sort keys and directions, paste modes and destinations, fill sizes, search
   options. A variant can use a cell reference, a text value or a typed value
   where a number is expected.
3. **Start states.** A case runs from a clean sheet and from a dirty start: an
   existing format, a merged cell, a hidden row, a frozen row, an active filter,
   an existing rule.
4. **Position and size.** A case acts on the first, a middle and the last cell of
   its range, and on far cells such as `A1000` and `Z1`. Where it is cheap, it
   also runs on 1,000 rows.
5. **Wrong input.** An operation also gets bad parameters: text where a number is
   expected, a reversed or empty range, a value that is valid in one locale only.
6. **Named fixtures.** A variant case never says "sample data" or "mixed values".
   It names a fixture whose cells are listed in full.
7. **Stated reads.** `Check` names what is read: value, type, shown text,
   alignment, edit-mode text, style, and what happens after undo and redo.
8. **Functions.** Each function gets ten kinds of case, and its arguments come
   from the pool of the type each argument expects.
9. **New cases.** Any case added later follows rules 1 to 8 when it is added.
   Adding a feature adds its depth in the same change.

A case that follows these rules is still one case ID. Its variants are scored per
cell, as in section 6.5, so depth raises the evidence behind a case without
inflating the case count.

### 6.3 Output cases

Starting cells, actions, cells to read back, expected result. A case belongs to
one feature.

```json
{
  "id": "sort.number.column-asc",
  "feature": "sort.number",
  "priority": "P0",
  "tags": { "operation": "sort", "type": "number", "scope": "column" },
  "setup": { "A1:A5": [10, -1, 1.5, 0, 100] },
  "actions": [{ "do": "sort", "range": "A:A", "order": "asc" }],
  "read": "A1:A5",
  "expected": { "values": [-1, 0, 1.5, 10, 100], "source": "unverified" }
}
```

`source` becomes `google` once captured. A case without a captured result counts
as untested.

Compare value, value type and displayed text, not format pattern strings. Fix
locale to `en_GB` (owner decision, 2026-12-18; slash dates are day first) and fix the time zone. Exclude volatile functions such as `NOW`
and `RAND`. Compare floating point numbers with a small tolerance.

### 6.4 Interaction cases

Starting state, a list of keys and clicks, and what should be true afterwards:
active cell, selection, edit mode, cell text, formula text or open popup.

```json
{
  "id": "formula.input.f4-cycle",
  "setup": { "A1": 5 },
  "steps": ["select B1", "type =A1", "press F4"],
  "expected": { "editorText": "=$A$1", "source": "unverified" }
}
```

Google's behaviour is observed once, by a person or a browser session, and
recorded. dSheet is replayed in a real browser against the demo app, because these
behaviours live in the UI. Playwright is the proposed runner and would be a new
dev dependency. Look and layout are not compared.

### 6.5 Scores

Let `w` be the priority weight. Out-of-scope features are left out and listed.

| Number | Definition |
|---|---|
| Coverage | sum of `w × coverage` (none 0, partial 0.5, full 1) ÷ sum of `w` |
| Tested | sum of `w` for present features with at least one output result ÷ sum of `w` for present features |
| Fidelity | sum of `w × pass rate` over tested features ÷ sum of `w` over tested features |
| Interaction | same formula as Fidelity, over interaction cases |

- "Present" means coverage is `partial` or `full`. A feature with coverage `none`
  is not counted in Tested, Fidelity or Interaction.
- A case for the missing part of a partial feature still runs and fails.
- Report each number per area and overall, with every failing P0 case listed.
- Formula functions have their own section and are **not** in the overall
  numbers, so that about 500 functions do not swamp everything else. References,
  error propagation, recalculation and named ranges stay in the main catalog.

### 6.6 Target

The owner asked for 80–90% compatibility. Proposed definition:

- Tested at least 90%.
- Coverage × Fidelity at least 80% overall, at least 90% on P0.
- No Interaction target yet; set it after the first measurement.

80% coverage with 80% fidelity is 64%, not 80%. The current baseline is unknown.

### 6.7 Capturing Google's results

A script creates a scratch spreadsheet through the Google Sheets API, applies the
case, reads the result and writes it into the repo.

- Typed input:
  [`ValueInputOption=USER_ENTERED`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueInputOption)
- Displayed text:
  [`ValueRenderOption=FORMATTED_VALUE`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueRenderOption)
- Sort, autofill, copy/paste, find/replace, validation:
  [`batchUpdate` requests](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request)

**Unverified:** that these behave the same as the Google Sheets UI. Spot-check by
hand early.

What the API cannot drive is checked by hand. A manual result records its date, is
marked manual, and counts like an automated one.

### 6.8 Replay and regressions

Output cases run in vitest, starting from
`src/sheet-binding/testing/engine-harness.ts`. Each action calls the same core
function the UI calls. Candidates in `src/sheet-engine/core/modules`:
`updateCell`, `sortSelection`, `replaceAll`, `updateDropCell`, `insertRowCol`,
`deleteRowCol`, and `pasteHandlerOfCopyPaste` in `core/paste`.

**Unverified:** that these run without a DOM, and that no behaviour they need
lives only in React components. Check this first. Where it does not hold, move the
case to the browser runner or make it manual; do not copy UI logic into the test.

Known failures are listed in a committed file. The run fails when a case not on
the list fails, or when a listed case starts passing and was not removed.

### 6.9 Locations

- Catalog, cases, captured results: `src/parity/`
- Capture script: `scripts/parity/`, using `fetch` and an access token from an
  environment variable
- Generated report: `docs/parity/report.md`

### 6.10 Unit tests per component (owner requirement)

**Owner.** The result of this exercise is unit tests in the `fileverse-dsheet`
repo, so each component has unit tests for its parity with Google Sheets.

**Workflow (owner).**

1. Run the cases in [test-cases.md](test-cases.md) **in parallel** on dSheet and on
   Google Sheets.
2. **Write down every difference** and decide the **correct behaviour**. Google
   Sheets is the reference. If dSheet should differ on purpose, that is a product
   decision and is recorded as `intended` with a reason.
3. **Then** write the unit tests, one per confirmed behaviour, asserting the
   correct behaviour.

So a unit test is written **after** a difference has been observed and the right
result decided. No unit test asserts an expected value taken from model memory.

**Proposed (not yet confirmed by the owner).**

- A test lives next to the component it covers, as the repo already does
  (`*.test.ts` beside `src/sheet-engine/core/modules/*.ts`), and runs with
  `npm run test:unit` (vitest).
- A test names its case ID, for example `entry.number.type-samples`, so a failing
  test points back to this list.
- Tests that need only the engine run headless through
  `src/sheet-binding/testing/engine-harness.ts`. Behaviour that lives in the React
  UI (interaction cases, section 4 of the case list) stays a browser test, as in
  section 6.4.
- A behaviour dSheet does not yet match is a test that is written, expected to
  fail, and listed in the known-failures file (section 6.8). It is not skipped
  and it is not deleted.
- Depth (section 6.2.1) applies to unit tests as well: a test uses the type's whole
  pool and its parameter variants, for example with `it.each`.

**Unverified:** that every component can run headless. Engine functions such as
`updateCell`, `sortSelection` and `replaceAll` are called from existing vitest
files (`rerun.test.ts`, `sort-outside-formulas.test.ts`), which suggests typing,
sort and search can. Filter, paste, autofill, import/export and the interaction
cases are not yet checked.

## 7. Order of work (Proposed)

1. Complete the inventory and coverage marks. Answers "what is missing"; needs no
   test code.
2. Check that the engine runs headless.
3. Enter/edit and number formats across data types: capture, replay, score,
   report.
4. The remaining areas, P0 first.
5. Interaction cases.
6. After each area is run on both products and its differences are decided, write
   that area's unit tests (section 6.10).

The fixing loop: run one area, group failures by root cause, fix P0 groups first,
move each fixed case to the must-pass set.

## 8. Needed from the owner

- Approve this design.
- Set up Google API access for capture.
- Review priorities (P0/P1/P2) and coverage marks.
- Sign in to Google Sheets if an agent is to walk its menus and behaviours.

## 9. Sample cases: numbers

These 26 rows show the shape only. They are shallow on purpose. Real cases follow
section 6.2.1 and are in [test-cases.md](test-cases.md).

The shape is approved by the owner. Expected results are the assistant's
**predictions** of Google Sheets, not captured. `S` = A1:A5 holding
`10, -1, 1.5, 0, 100`.

| # | Case | Action | Expected |
|---|---|---|---|
| 1 | enter, cell | type `007`, `1,234.5`, `.5`, `1e15`, ` 42 ` | all numbers; shows `7`, `1,234.5`, `0.5`, `1E+15`, `42` |
| 2 | format, cell | `1234.5` as `#,##0.00` | `1,234.50` |
| 3 | format, row | percent on row 1 holding `0.5, 1` | `50.00%`, `100.00%` |
| 4 | format, column | 2 decimals on A, then type `3` in A9 | `3.00` |
| 5 | format, range | scientific on `S` | A5 shows `1.00E+02` |
| 6 | conditional, column | greater than 1 on A | A1, A3, A5 highlighted |
| 7 | conditional, range | between 0 and 10 on `S` | A1, A3, A4 highlighted |
| 8 | formula, cell ref | `=A1+A2` | `9` |
| 9 | formula, range ref | `=SUM(S)`, `=AVERAGE(S)` | `110.5`, `22.1` |
| 10 | sort, column | ascending | `-1, 0, 1.5, 10, 100` |
| 11 | sort, range | descending on A, B holds row labels | labels move with numbers |
| 12 | filter, column | hide value `0` | row 4 hidden |
| 13 | filter, range | hide `-1` on A:B | row 2 hidden in both |
| 14 | validate, cell | number 1–10, type `11` | rejected or flagged |
| 15 | validate, column | same on A | A2, A4, A5 flagged |
| 16 | validate, range | same on `S` | same three flagged |
| 17 | copy, cell | A1 → C1 | `10`, format kept |
| 18 | copy, row | row 1 → row 8 | identical |
| 19 | copy, column | A → D | identical |
| 20 | copy, range | `S` → C1:C10 | pattern repeats twice |
| 21 | autofill down | select `1, 2`, fill to 5 rows | `1, 2, 3, 4, 5` |
| 22 | autofill right | single `7`, fill 3 cells | `7, 7, 7` |
| 23 | find, column | find `1` | matches `10, -1, 1.5, 100` |
| 24 | replace, range | `0` → `5`, whole cell only | only A4 becomes `5` |
| 25 | xlsx round trip | export, import | same values and formats |
| 26 | csv round trip | export, import | same displayed text |

Cases 14–16 are expected to fail: number validation is commented out in
`src/sheet-engine/react/components/DataVerification/index.tsx`.

## 10. Feature inventory (seed)

A first pass. Not complete and not verified by running.

- **Status** comes from reading and searching code. Nothing was run, so `yes`
  means "code exists", not "behaves like Google Sheets".
- `not found` means a name search and code reading found nothing. It can be wrong.
- `?` means not checked.
- The basic / intermediate / advanced split is a judgement call.

### Sources

| Source | Size | Gives |
|---|---|---|
| [Sheets API requests](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request) | 74 | Operations |
| [Function list](https://support.google.com/docs/table/25273) | 515 names | Formulas |
| [Keyboard shortcuts](https://support.google.com/docs/answer/181110) | full PC list | UI actions |
| [Condition types](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#ConditionType) | 36 | Validation, conditional format and filter rules |

The function page was truncated when fetched; part of the list comes from a
summary of it.

### Basic

| Feature | Status |
|---|---|
| Type, edit, delete; value type detection | yes |
| Bold, italic, underline, strikethrough, colors, borders, alignment | yes |
| Text wrap, rotation | ? |
| Number, currency, percent, date, time, scientific, accounting formats | yes |
| Custom number format | ? |
| Copy, cut, paste, paste values only | yes |
| Undo, redo | ? |
| Insert and delete rows, columns | yes |
| Resize rows and columns; auto-fit | ? |
| Hide and unhide rows, columns | yes |
| Freeze rows, columns | yes |
| Merge and unmerge | yes |
| Sort A-Z, Z-A | yes |
| Filter by value | yes |
| Find and replace | yes |
| Autofill | yes |
| Add, rename, duplicate, delete, reorder sheets | ? |
| Hyperlinks | yes |
| Import xlsx, csv, ods; export xlsx, ods, csv, json | yes |
| Print and PDF export | not found |

### Intermediate

| Feature | Status |
|---|---|
| Data validation: dropdown, checkbox, date | yes |
| Data validation: number, text, custom formula | not found (number and text are commented out) |
| Dropdown from a range | ? |
| Conditional format: value, text, date rules | yes |
| Conditional format: custom formula | not found |
| Conditional format: color scale | not found in the menus (component exists, import commented out) |
| Filter by condition, filter by color | not found (commented out) |
| Filter views (saved filters) | not found |
| Sort by several columns | yes |
| Named ranges | yes |
| Notes and comments | yes |
| Paste special: format only, transpose, column widths | not found |
| Move rows or columns by dragging | ? |
| Insert or delete cells with shift | ? |
| Split text to columns | yes |
| Remove duplicates | yes |
| Trim whitespace | not found |
| Randomize range | not found |
| Alternating colors (banding) | not found |
| Group rows and columns | not found |
| Show formulas | ? |
| Images in cells and over cells | ? |
| Quick sum of a selection | ? |

### Advanced

| Feature | Status |
|---|---|
| Charts | not found (Dune embed only) |
| Pivot tables | not found (model remnants only) |
| Tables with column types | not found |
| Slicers | not found |
| Protected ranges and sheets | not found (code commented out) |
| Spilling array results | ? |
| LAMBDA, LET, MAP, REDUCE, BYROW, BYCOL, SCAN, MAKEARRAY | not found |
| QUERY | not found |
| IMPORTRANGE, IMPORTDATA, IMPORTHTML, IMPORTXML, IMPORTFEED | not found |
| Cross-sheet references | ? |
| Smart chips | not found |
| Connected data sources | not found |
| Developer metadata, Apps Script, macros | not found |

### Interaction (how it feels to use)

`?` means not checked or the search was inconclusive. "Src" says whether the
Google behaviour was read on a Google help page (`page`) or is from model memory
and still has to be confirmed in Google Sheets (`memory`).

#### Entering and editing data

| Behaviour | Status | Src |
|---|---|---|
| Typing on a selected cell replaces its content | ? | memory |
| F2 or double-click edits in place | yes | memory |
| Enter commits and moves down, Tab moves right, Escape cancels | ? | memory |
| Line break inside a cell | ? | memory |
| Suggestion from earlier values in the column | not found | memory |
| Typed numbers, dates, percentages detected and aligned | yes | memory |
| Drag the fill handle | yes | memory |
| Double-click the fill handle to fill down | not found | memory |
| Smart fill and smart cleanup suggestions | not found | memory |
| Drag selected cells by their border to move them | ? | page |
| Insert date or time by shortcut | ? | page |

#### Writing a formula

| Behaviour | Status | Src |
|---|---|---|
| Function name suggestions while typing | yes | memory |
| Argument help box | yes | page |
| Click or drag cells to insert a reference | yes | page |
| Ctrl/Cmd-click adds a second range | ? | page |
| Arrow keys pick a reference | yes | page |
| F2 toggles between picking a reference and moving the text cursor | ? | page |
| Referenced ranges highlighted in colours | yes | page |
| F4 cycles absolute and relative | yes | memory |
| Missing closing parenthesis added | yes | memory |
| Result preview while typing | not found | memory |
| Suggested formulas and corrections | not found | page |
| Error tooltip on hover | yes | memory |
| Pick a reference on another sheet | ? | memory |
| Resize the formula bar | ? | page |

#### Changing an existing formula

| Behaviour | Status | Src |
|---|---|---|
| Edit in the formula bar or in the cell, kept in step | ? | memory |
| Drag a highlighted range or its corner to change the reference | ? | memory |
| References shift on row or column insert and delete | yes | memory |
| References follow cells moved by cut and paste | ? | memory |
| Relative references shift on copy, absolute ones do not | yes | memory |
| Sheet rename updates references | ? | memory |
| Sheet delete gives `#REF!` | ? | memory |

#### Selection, navigation and everyday actions

| Behaviour | Status | Src |
|---|---|---|
| Click and Ctrl/Cmd-click row and column headers | ? | page |
| Shift-click and Ctrl/Cmd-arrow selection | yes | memory |
| Sum, average, count of the selection shown | yes | page |
| Name box jump to a cell or range | yes | memory |
| Paint format | yes | memory |
| Double-click a header edge to fit | yes | page |
| Drag the freeze line | ? | memory |
| Add more rows at the bottom | ? | page |
| Checkbox click and dropdown pick | ? | memory |
| Filter menu from the header cell | yes | memory |

Sources read:
[formulas](https://support.google.com/docs/answer/46977),
[other sheets](https://support.google.com/docs/answer/75943),
[sum and average](https://support.google.com/docs/answer/66032),
[rows, columns, cells](https://support.google.com/docs/answer/54813),
[freeze, group, merge](https://support.google.com/docs/answer/9060449).

### Functions

Compared 180 commonly used names, chosen by hand, against
`@fileverse-dev/formulajs` 4.4.55. The other 335 are not compared.

59 are not in the library. `INDIRECT` and `OFFSET` are handled by the engine.
`FILTER`, `ARRAYFORMULA`, `SPARKLINE`, `SHEET` and `CELL` are mentioned in engine
code and need checking.

Not in the library:

- **Array and lambda:** LAMBDA, LET, MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY,
  HSTACK, VSTACK, TOCOL, TOROW, WRAPCOLS, WRAPROWS, CHOOSECOLS, CHOOSEROWS,
  FLATTEN, ARRAY_CONSTRAIN, ARRAYFORMULA, FILTER, SORTN, RANDARRAY
- **Text:** SPLIT, JOIN, REGEXEXTRACT, REGEXMATCH, REGEXREPLACE
- **Lookup and info:** ADDRESS, FORMULATEXT, GETPIVOTDATA, INDIRECT, OFFSET,
  ISEMAIL, ISFORMULA, ISREF, ISURL, SHEET, SHEETS, CELL, COUNTUNIQUE
- **Conversion:** TO_DATE, TO_DOLLARS, TO_PERCENT, TO_PURE_NUMBER, TO_TEXT
- **Web and Google:** QUERY, IMPORTRANGE, IMPORTDATA, IMPORTFEED, IMPORTHTML,
  IMPORTXML, ENCODEURL, HYPERLINK, IMAGE, SPARKLINE, GOOGLEFINANCE,
  GOOGLETRANSLATE, DETECTLANGUAGE, AI

### Not yet covered by any source above

- Menu items and dialogs (needs a walk through the Google Sheets UI)
- Zoom, gridlines, locale and calculation settings
- Version history, sharing, collaboration
- Mobile, offline, accessibility

## 11. Where things live in the code

Read on `main`, not run. Paths are relative to the repo root.

| Topic | Location |
|---|---|
| Editor toolbar and menus (what ships) | `src/editor/constants/shared-constants.ts` |
| Engine default menus | `src/sheet-engine/core/settings.ts` |
| Keyboard handling | `src/sheet-engine/core/events/keyboard.ts`, `keyboard-shortcut-utils.ts`, `shortcuts-v2.ts` |
| Formula names | `src/sheet-engine/formula-parser/supported-formulas.js` (keys of `@fileverse-dev/formulajs`) |
| Cell model | `Cell` in `src/sheet-engine/core/types.ts` |
| Formula error codes | `src/sheet-engine/formula-parser/error.js` |
| Import and export menus | `src/editor/components/import-button-ui.tsx`, `export-menu-section.tsx` |
| Headless test harness | `src/sheet-binding/testing/engine-harness.ts`, `bound-engines.ts` |
| Test runner | vitest, `npm run test:unit` |

Menus are not proof of support: parts of data validation, filtering and color
scales are commented out.
