# dSheet vs Google Sheets parity harness

The harness runs the same steps on dSheet and on Google Sheets, reads both
results back, and reports every difference. **Google Sheets is the reference.**
A difference must be classified by hand, or the run fails.

- [How it works](#how-it-works)
- [Setup](#setup)
- [Running it](#running-it)
- [Reading a run](#reading-a-run)
- [What is compared](#what-is-compared)
- [Test areas](#test-areas)
- [Rules](#rules)
- [Adding a case](#adding-a-case)
- [Bug records](#bug-records)
- [Adding an area](#adding-an-area)
- [Adding a step, a control or a compared field](#adding-a-step-a-control-or-a-compared-field)
- [Triage](#triage)
- [Traps already found](#traps-already-found)
- [Limits](#limits)
- [File map](#file-map)

Background: [docs/parity/gsheets-parity.md](../../docs/parity/gsheets-parity.md)
(goals and rules), [docs/parity/test-cases.md](../../docs/parity/test-cases.md)
(case inventory) and [../PARITY.md](../PARITY.md) (registry of classified
differences, empty until the first run is triaged).

## How it works

A **case** is plain data: a list of steps ("type `£5` in A1", "apply currency")
and the cell ranges to compare. It holds no browser code, so one definition
drives both products.

```
cases/*.ts ──► runner.ts ──┬─► dsheet-steps.ts ─► dSheet demo in Playwright ──► snapshot ─┐
                           │                                                              ├─► normalize ─► compare ─► report
                           └─► google-steps.ts ─► Sheets API and Chrome UI ─► API read ───┘                   ▲
                                                                                                          PARITY.md
```

For each case:

1. A new Google spreadsheet is created through the API (locale `en_GB`, time
   zone UTC). The run stops if Google reports anything else.
2. A new dSheet opens in a fresh browser context: the `branch` demo build with
   the store on. dSheet sheets are not saved.
3. The steps run on both sides, one step at a time, dSheet first.
4. Each side is read until two reads in a row match (30 s cap).
5. The two snapshots are normalised, compared and matched against `PARITY.md`.

**The two sides are driven differently.**

| | dSheet | Google |
|--|--|--|
| Typed input | keyboard | API (`USER_ENTERED`), or keyboard with `drive: 'ui'` |
| Toolbar, fill, move, paste | UI | UI, in Chrome for Testing |
| Reading results | the grid's data in the page | `spreadsheets.get` |

Three planted cases check the harness itself:

| Case | Expected | If not |
|--|--|--|
| `ORC-01` same value on both sides | SAME | the summary says `ORACLE BROKEN`; ignore the whole run |
| `ORC-02` `1` on dSheet, `2` on Google | NEW, in A1 only | same. This NEW is expected in every run |
| `CAL-01` ten inputs typed by UI and by API on Google | identical reads | API typing is not a fair stand-in for typing |

## Setup

Needed once per machine. Runs so far used macOS and Node 23.

```bash
cd e2e
```

```bash
npm ci
```

```bash
npx playwright install chromium
```

### Google account

1. Use a test Google account that holds nothing else.
2. In a Google Cloud project, enable the Sheets API and the Drive API. Create an
   OAuth client of type **desktop app**.
3. Create `e2e/.gsheets/token.json` with the client's values:

   ```json
   { "client_id": "...", "client_secret": "..." }
   ```

4. Start the test browser, then sign in to the test account in it by hand:

   ```bash
   npm run gsheets:chrome
   ```

5. Grant access. Tick **both** permission boxes (`spreadsheets` and
   `drive.file`). This saves a refresh token into `token.json`:

   ```bash
   npm run gsheets:consent
   ```

6. Check the attach and the sign-in:

   ```bash
   npm run gsheets:check
   ```

The token may expire after 7 days while the OAuth app is in testing mode
(not verified). If the API starts refusing it, run `gsheets:consent` again.

Why Chrome for Testing on port 9223: regular Chrome refused the Playwright
attach, and Google blocks automated sign-in, so the sign-in is manual.

### Secrets

`e2e/.gsheets/` (token, browser profile, run counter) and `e2e/results/` (which
holds sheet URLs) are git-ignored. Never print or commit a token, a sheet ID or a
sheet URL. `redact()` in `gsheets/auth.ts` strips them from errors and from the
summary.

## Running it

All commands run in `e2e/`.

| Command | Does |
|--|--|
| `npm run build-targets` | builds the demos; needed after **any** change outside `e2e/`, documentation included |
| `npm run gsheets:chrome` | starts the signed-in test browser |
| `npm run parity` | all cases, then the summary |
| `npm run parity -- --grep "ORC\|DEC-0"` | one area. **Always include `ORC`** |
| `npm run parity:bugs` | runs the cases (all, or `-- --grep "<pattern>"`; `ORC` is added to a grep for you), then writes the new differences as bug records to `../docs/parity/bugs/run-<n>.md` |
| `npm run parity:report` | rebuilds the last summary (`-- 17` for run 17) |
| `npm run parity:metric` | the parity metric of the last run: case parity and cell parity per area. `-- 20 --area entry.number` for run 20 and one area (a whole area or a prefix such as `entry`); also written to `PARITY-METRIC.md` in the run folder |
| `npm run parity:clean -- 17` | moves run 17's Google sheets to the trash |
| `npm run unit` | unit tests, no browser |
| `npm run typecheck` | TypeScript check |

And from the repository root:

```bash
npx eslint e2e --ext ts
```

A pattern matches case titles as well as IDs, so `DEC` also picks up a PCT case
with "decimals" in its title. Use `DEC-0`.

A case takes about 20 to 40 seconds. Cases run one at a time because they share
one browser and one clipboard. A run with failures exits non-zero; that is normal
while a difference is unclassified.

## Reading a run

Results are in `e2e/results/<run>/parity/`:

| File | Holds |
|--|--|
| `PARITY-SUMMARY.md` | verdict per case and every difference; safe to share |
| `cases/<id>.json` | the same data, exact values |
| `<sheet>.png`, `<sheet>.gsheets.png` | screenshots of each side |
| `<sheet>.dsheet.json` | the dSheet snapshot |
| `LINKS.md` | Google sheet URLs; never share |

Sheets are named `<run> - <number in run> - <UTC date>` on both sides.

| Verdict | Meaning |
|--|--|
| SAME | no difference |
| BUG | every difference is a `bug` row (or bugs mixed with milder rows) |
| INTENDED | every difference is `intended` (or mixed with `google-only`) |
| GOOGLE-ONLY | every difference is `google-only` |
| NEW | at least one difference has no row; needs triage |
| BLOCKED | a side could not run or did not settle; the reason names the step |

The summary also lists **stale** rows (they match nothing now: usually a fixed
bug, so remove them) and **ambiguous** ones (two rows match one difference).

## What is compared

Per cell, in the case's `read` ranges:

| Field | Meaning |
|--|--|
| `text` | what the cell shows |
| `formula` | the formula, with function names upper-cased and `,` separators |
| `value` | the stored value; `5` and `"5"` differ |
| `align` | the alignment as drawn |
| `numberFormat` | the format pattern; `General` counts as none |

Also: `edit` (the editor's text, only for `edit` steps), `clipboard` (only for
`clipboard` steps) and tab names.

**Not compared:** fonts, colours, borders, merges, row heights, column widths,
conditional formats, validation, filters, links, comments. A case about those
needs the reader extended first
([see below](#adding-a-step-a-control-or-a-compared-field)).

## Test areas

Area files go in `cases/`.

| Area | ID pattern | Status |
|--|--|--|
| Harness checks | `ORC-nn`, `CAL-nn` | 3 cases |
| Base grid: enter and edit | `entry.<type>.<case>` | 36 cases, generated, not yet run in full |
| Base grid: format | `format.<type>.<scope>` | 44 cases, generated; `format.number.*` run once (run 4) |
| Base grid: formula on each type | `formula.value.<type>.<cell\|range>-reference` | 24 cases, generated |
| Base grid: copy and paste | `copy-paste.<type>.<scope>` | 48 cases, generated |
| Base grid: autofill | `autofill.<type>.<down\|right>` | 24 cases, generated |
| Base grid: sort | `sort.<type>.<column-asc\|range-desc>` | 24 cases; `sort.number.*` run once (run 7), no BLOCKED |
| Base grid: find and replace | `find-replace.<type>.<find-column\|replace-range>` | 22 cases (no `empty` type); `find-replace.number.*` run once (run 10), no BLOCKED |
| Structure: insert and delete | `structure.reference.<case>` | 7 of the 12 cases (run 17: none BLOCKED; `insert-*` SAME, `delete-*` differ, awaiting triage) |

The base grid is generated by `cases/base-grid.ts` from the 12-value pools in
`cases/pools.ts` (`<type>` is one of the 12 data types, `<scope>` is cell, row,
column or range). Not yet covered, because the harness has no step or reader
for them: filter, validation, conditional format, insert and delete, import and export. Duration format cases are not generated
(dSheet has no duration format).

## Rules

1. **Google Sheets decides what is correct.** Do not write expected values into a
   case. Ticket notes are hypotheses only.
2. **Never add a normaliser rule or a `PARITY.md` row only to make a run green.**
3. **`intended` and `google-only` are product decisions.** Ask the owner, one
   difference at a time, and record the reason and date in the row.
4. **Rule out a harness fault before calling something a bug.** Open both
   screenshots.
5. **Write the test first.** Each case file has a `<area>.unit.ts`; every
   normaliser rule and step mapping has a unit test.
6. **No volatile formulas** (`TODAY`, `NOW`, `RAND`).
7. **A control that does nothing is a finding, not a failure.** Set
   `noChangeOk: true` so the run compares the cell instead of stopping.
8. **Selectors live in one place:** `../ui/` for dSheet, `../gsheets/ui.ts` for
   Google.
9. **No new npm dependency.**
10. After any change, `npm run unit`, `npm run typecheck` and the root ESLint
    command all pass.

## Adding a case

Add to the area's file. A case looks like this:

```ts
parityCase({
  id: 'CUR-05',               // unique
  title: 'negative amounts',
  ticket: 'TEC-2131',
  steps: [
    { do: 'type', at: 'A1', text: '-€5' },
    { do: 'format', at: 'A2', kind: 'currency', noChangeOk: true },
    { do: 'type', at: 'A2', text: '-5', drive: 'ui' },
    { do: 'type', at: 'B1', text: '=A1+A2' },
  ],
  read: ['A1:B2'],
});
```

Available steps (`model.ts`):

| Step | Fields | Note |
|--|--|--|
| `type` | `at`, `text`, `drive?` | `drive` affects Google only |
| `format` | `at` (cell, range, whole columns `A:A` or whole rows `3:3`), `kind`, `pattern?`, `noChangeOk?` | `percent`, `currency`, `decimal+`, `decimal-`, `number`, `plain`, `date`, `clear-format`, `scientific`, `accounting`, `financial`, `currency-rounded`, `time`, `date-time`, `duration`, `custom` (needs `pattern`) |
| `undo`, `redo` | `times?` (1 to 50, default 1) | Cmd or Ctrl + Z and Y on Google; the toolbar buttons on dSheet |
| `dirty` | `start` | a start state: `merge`, `hide-row`, `hide-col`, `freeze`, `filter`, `rule`. Google gets it through the API, dSheet through its UI. It is setup, not compared |
| `wrap` | `at`, `mode` | `wrap` or `clip`; overflow is the default |
| `fill` | `from`, `to` | drag the fill handle |
| `move` | `from`, `to` | drag the selection border |
| `clear` | `at` | the Delete key |
| `copy`, `paste` | `at`, `mode?` | `values`, `edit`, `format`, `formula`, `transpose` or `column-widths`; default is a normal paste. `copy` takes the same scopes as `format` |
| `paste-text` | `at`, `text`, `html?`, `edit?` | paste content from outside; `edit` pastes into the cell editor |
| `clipboard` | `at` | copy, then compare the plain text exactly and the HTML table structure |
| `cross-paste` | `from`, `range`, `to` | copy, paste at `to` in the source product and in the other one |
| `edit` | `at` | open edit mode and compare the editor text |
| `sort` | `at`, `dir` | sort the range by the column it starts in (Data > Sort range on Google, toolbar Sort Range on dSheet). No header option, no second key: dSheet has neither |
| `insert`, `delete` | `axis` (`rows` or `columns`), `at` (a row number or column letter), `count?` | insert above row `at` or left of column `at`, or delete from `at` on, `count` at once. dSheet: select the cells, right-click, cell menu ("Insert N rows above", "Delete selected Row"); Google: Name Box, then Insert > Rows or Edit > Delete. |
| `{ do: 'delete-picked', rows?: [{ at, count? }], cells?: ['B3', 'A7:B8'], via }` | Delete the rows of separate picks, made by dragging with Ctrl/Cmd on the row headers (`rows`) or in the grid (`cells`). `via`: `header-menu` (rows only), `cell-menu` or `shortcut` (Ctrl/Cmd+Alt+-). Where Google offers nothing (cell menu with separate cells picked) nothing is pressed; where its shortcut menu names only the first pick, that entry is chosen. On Google the header or cell menu is opened on the last pick, because a right-click on an earlier one drops the others, and the step throws when the Name Box does not show the last pick. Cell picks after a paste can be BLOCKED by Google's paste-options button (see `../../docs/parity/test-cases.md`). If dSheet refuses, its alert is closed and the rows that stay are the difference. All picks must be on screen |
| `name` | `name`, `at` | a named range. dSheet: the named ranges panel; Google: `addNamedRange` through the API |
| `type-column` | `at`, `texts`, `drive?` | a column of typed texts from `at`; `null` skips a cell. One API write on Google (quota: 60 writes a minute), one keyboard entry per cell on dSheet |
| `find-replace` | `find`, `replace`, `in`, `matchCase?`, `entireCell?`, `formulas?` | replace all in a specific range. `find`/`replace` are text, or `{ shown: 'K1', part?: 'half' }`: the text that cell shows, read by each side from its own sheet. A plain find leaves nothing a snapshot reads, so matches are read after a replace all |

Optional case fields:

| Field | Use |
|--|--|
| `tolerance` | relative tolerance for number `value` differences; floating-point cases only |
| `googleSteps` | replaces `steps` on Google; for the planted cases only |
| `calibrate` | two Google ranges that must read the same |
| `phase` | `create` (default), `modify` or `reuse` |

Guidelines:

- **Type into an already formatted cell with `drive: 'ui'`.** The API may not
  apply the cell's format the way typing does.
- A `dirty` start that Google refuses (for example freezing a row that cuts
  through a merged cell) stops the case; choose a layout both accept.
- Put each variation in its own cell. A case reads only the final state.
- Include every cell you care about in `read`; anything outside is ignored.
- Keep default row heights and column widths: `fill` and `move` rely on them.
- Keep inputs independent. One broken input can poison every formula over it
  (a `£` bug once hid what CUR-03 was meant to test).

## Bug records

`npm run parity:bugs` writes `docs/parity/bugs/run-<n>.md`. Cells that differ in
the same field with the same value shape (digits and leading sign ignored) are
one record. A record holds the repro steps for its example cell, the typed
input, both values, the other affected cells, the cases it spans and a `verify`
command. Differences already in `PARITY.md` and the `ORC` cases are left out;
BLOCKED cases are listed with their reason. A broken oracle puts `ORACLE BROKEN`
at the top.

The grouping is mechanical and only a first pass. Two causes can share a group
(large numbers losing digits and floating-point trimming both read as
`value: number vs number`), and one cause can span groups. Split or merge them
by hand, and check for a reader fault before filing a record as a bug. The
command exits 0 even when differences are unclassified.

## Adding an area

1. **Unit test first**, `<area>.unit.ts` (copy `oracle.unit.ts` for the shape). Check: the case
   IDs, the ticket, a non-empty `read`, no volatile formula, `drive: 'ui'` on
   formatted cells, and a driver on both sides for every step.
2. Run `npm run unit`; it fails.
3. Write `cases/<area>.ts`, following `cases/oracle.ts`.
4. Add `...<AREA>_CASES` to `cases/index.ts`.
5. `npm run unit`, `npm run typecheck`, ESLint.
6. `npm run parity -- --grep "ORC|<AREA>-0"`.
7. [Triage](#triage), then write `docs/parity/triage-<area>.md`.

## Scope: only what dSheet has

Decision (owner, 2026-12-18): a case tests only what dSheet has, run on Google
for comparison. A feature dSheet lacks is out of scope, so no case is written
for it and BLOCKED is not an expected verdict. Everything runs in `en_GB`;
dSheet has no locale setting, so there are no locale cases.

The drivers still know some Google controls dSheet does not have (below). A step
that uses one stops with `dSheet has no control for ...` and the case is
BLOCKED, so a case written by mistake shows up instead of passing quietly.
Checked on 2026-12-18 in the demo build:

| Step | dSheet |
|--|--|
| `format` `custom`, `financial`, `currency-rounded`, `duration` | no menu entry; its number format menu holds Auto, Plain, Number, Percent, Scientific, Accounting, Currency, Date, Time, Time 24H, Date time, Date time 24 H |
| `paste` `format`, `formula`, `transpose`, `column-widths` | the context menu has only Cut, Copy and Paste |

## Adding a step, a control or a compared field

**A new toolbar format** (for example bold):

1. dSheet: add a helper in `../ui/toolbar.ts` and unit-test what can be tested
   without a browser.
2. Google: add the selector and the click in `../gsheets/ui.ts`.
3. Add the `kind` to `model.ts` and map it in `dsheet-steps.ts` and
   `google-steps.ts`.

**A new step** (for example insert row): add it to `ParityStep` in `model.ts`,
then to `dsheetActions`, `runDsheetSteps`, `googleActions` and `runGoogleSteps`.
TypeScript points at some gaps, not all: both `run…Steps` functions end in an
`else` that treats an unknown action as `edit`, so add your branch above it.
Unit-test both mappings.

Use the gesture a user would use, and the same one on both sides where both have
it. Where they differ, say so in the triage document.

**A new compared field** (for example bold or borders):

1. Google: add it to `GRID_FIELDS` and `CellData` in `../gsheets/api.ts`, and map
   it in `../gsheets/read.ts`.
2. dSheet: report the same shape from `../read/normalize.ts`.
3. Add the name to `CellField` in `../read/diff.ts`, to `PARITY_FIELDS` in
   `compare.ts` and to `FIELDS` in `registry.ts`.
4. Keep it out of the default fields in `diff.ts`, so the build-against-build
   scenarios do not change.
5. Unit-test each mapping.

**A normaliser rule** (`normalize.ts`) is only for the same thing read two ways,
for example two spellings of one error. If a user would see or get something
different, it is a difference and not a rule.

## Triage

For each NEW difference, in this order:

1. **Harness fault?** Check both screenshots. Did the step happen on both sides?
   Fix the helper and rerun.
2. **Representation?** Same thing, read differently: fix the reader or
   normaliser, with a unit test.
3. **Bug?** Add a section to the bug issue (title, priority, steps, result table,
   case IDs) and a `bug` row. Say what was reproduced and what was only inferred.
4. **Deliberate?** Ask the owner. Then add an `intended` or `google-only` row
   with the reason.

### `PARITY.md` rows

```
| Case | Tab | Cell | Field | dSheet | Google | Class | Ref |
| CUR-03 | Sheet1 | F4 | text | "€2" | "2" | bug | TEC-3480 |
```

- A row matches only when case, tab, cell, field and **both values** match.
- Values are JSON: `"5"` is text, `5` a number, `null` empty, `true` a boolean.
  Write `\|` for a pipe.
- `Ref` is the ticket for a `bug`, the reason for the others.

Copy values from `cases/<id>.json` rather than typing them. This prints one row
per unclassified difference of a case; set the run and case first:

```bash
node -e 'const [run,id]=process.argv.slice(1);const r=require(`./results/${run}/parity/cases/${id}.json`);for(const d of r.diffs.filter(d=>d.class==="new"))console.log(`| ${id} | ${d.tab} | ${d.cell} | ${d.field} | ${JSON.stringify(d.left).replace(/\|/g,"\\|")} | ${JSON.stringify(d.right).replace(/\|/g,"\\|")} | bug | TEC-3480 |`)' 020 CUR-01
```

## Traps already found

| Trap | Handled by |
|--|--|
| Playwright sends `£` and `€` without a keypress, so dSheet lost a first `£` | `typeAt` sends a real keydown (`splitFirstKey`) |
| Google shows its draggable border only after the line is hovered; a plain drag just selects | `moveG` |
| A format button that changes nothing made the run stop | `noChangeOk` |
| dSheet's toolbar `$` only opens a picker | currency uses the format menu's "Currency" |
| dSheet has no toolbar button for clear formatting | Cmd or Ctrl + backslash, as in Google |
| Google's "Clear formatting" keeps the number format | not a fault; observed 2026-12-16 |
| Google's plain text format has no pattern | reader writes `@` |
| Below about 1000 px Google folds its toolbar away | the window is set to 1440 × 900 |
| Google's find dialog checkbox spans are not clickable | `replaceAllG` reads the state from the span, clicks the label |
| dSheet disables Replace all when "Replace with" is empty | out of scope: no case replaces with nothing; the driver stops with `dSheet has no control for ...` |
| dSheet Replace all ignores "Specific range" and replaces on the whole sheet (source: `SearchReplace/index.tsx` forces `thisSheet`; confirmed live 2026-12-18) | not a harness fault: `find-replace.*` cases show it as differences once Google's range is honoured |
| dSheet's text paste skips any line with fewer tab-separated fields than the first line (`paste-internals.ts`); Google keeps it | structure fixtures are padded to full width; likely a real paste difference |
| dSheet's rows-and-columns header menu has no Delete entry for rows reached by keyboard, and a header click cannot reach a scrolled-away row | structure steps use the cell menu on a Shift+arrow cell selection |
| dSheet's selected-cell marker moves with a transition | `stableBox` reads it once it stops |
| dSheet has 84 rows and 60 columns, and a selection stops there | structure cases use row 80 for "far" and 80 rows for "many" (spec: 1000 and 100) |
| Google's Edit > Delete items read "Row 43(D)": the number is bold and an accelerator follows | `googleDeleteLabel` allows both |
| A renamed Google control hangs | 30 s action timeout; the case is BLOCKED with the step name |

The dSheet `align` value is computed by a copy of `normalizedCellAttr` from
`src/sheet-engine/core/modules/cell.ts`. If that function changes, change
`../read/normalize.ts` too.

## Structure cases

One case reads one final state, and an insert or delete shifts everything after
it, so each variant has its own copy of the fixture (a 5 by 3 block of 1..15
by row, with SUM of it, a cell, an absolute cell, a whole column and a whole row
in a row under it; the spec has them beside the block, which loses them when the
first row is deleted). Rows cases stack the copies, columns cases lay them side
by side, and operations run from the last copy to the first so positions hold.
"Then undo" is an operation followed by its undo on one copy; only the final
state is read, so undo is checked as "the copy is as it was".

Not built: `insert-row-in-rule-range`, `delete-row-with-merge`,
`insert-row-with-frozen-and-filter` (rule ranges, merges, freeze and filter are
not compared fields), `delete-row-whole-sheet` (needs the sheet size as a field)
and `insert-row-cross-sheet` (needs a second tab: `addSheet` on Google, tab
creation on dSheet, and per-tab `read` ranges).

## Limits

- One tab per case. Multi-tab cases need work in `gsheets/api.ts` and the drivers.
- `fill` and `move` assume default cell sizes; `move` handles a selection one
  column wide.
- `align` is the nominal alignment, not where an overflowing value is drawn.
- Wrapped or clipped text is visible only in screenshots.
- Google can rename a control or change behaviour at any time; each summary
  records the date and locale.
- Only the `branch` build is compared. A bug listed here was not checked on
  `main` unless its entry says so.
- Whether Google's terms allow scripted use of the Sheets UI was not confirmed.

## File map

```
e2e/
  PARITY.md              registry of classified differences
  parity/
    cases/               one file per area, index.ts lists them
    model.ts             ParityCase and ParityStep
    run.spec.ts          Playwright entry: wires both sides together
    runner.ts            step order, settling, timeouts, BLOCKED
    dsheet-steps.ts      step -> dSheet actions
    google-steps.ts      step -> Google actions
    normalize.ts         representation rules
    compare.ts           diff and classify
    registry.ts          reads PARITY.md
    report.ts            PARITY-SUMMARY.md
    files.ts, names.ts   result folders, run numbers, sheet names
    cases/pools.ts       the 12-value input pool per data type
    cases/base-grid.ts   generates the base-grid cases from the pools
    cases/sort.ts        sort cases
    cases/find-replace.ts  find and replace cases
    cases/structure.ts   insert and delete rows and columns (one fixture copy per variant)
    bugs.ts              groups NEW differences into bug records
    run-cli.ts, report-cli.ts, bugs-cli.ts, clean.ts    the npm commands
    *.unit.ts            unit tests
  gsheets/               Google sign-in, API, reader, UI selectors
                         (sort-labels.ts, structure-labels.ts: Google's menu labels)
  ui/                    dSheet UI helpers (sort.ts, find.ts, structure.ts: sort, replace all, insert and delete)
  read/                  snapshot types, dSheet reader, diff
```
