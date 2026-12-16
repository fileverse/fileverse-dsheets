# dSheet vs Google Sheets parity suite: design

Ticket: TEC-3461. Branch: `nk/ysheetstore-e2e` (PR 491, draft). Status: draft for review, 2026-12-15. Implementation plan: `docs/superpowers/plans/2026-12-15-dsheet-gsheets-parity.md`.

## Summary

We run the same cases in dSheet and in Google Sheets, read what each shows in every cell (value, displayed text, formula, error, alignment, number format), and diff the two. Google Sheets is the reference. Every difference is then classified as a dSheet bug (own ticket), an intended difference (reason recorded) or Google-only behaviour we will not match. Nothing is fixed by this work.

Decisions already taken:
- dSheet side: the package demo, store on (permanent), one leg, sheets not saved.
- Google side: a test Google account. Typed input goes through the Sheets API; toolbar and clipboard actions go through the real UI in a manually signed-in Chrome; every read goes through the API.
- Scope: wave 1 only for now (number and text, percentage, decimal, currency, dates, paste). Function-by-function behaviour is out.
- Sheets on both sides share one name, `<run> - <sheet> - <date>`, so each can be found by hand.

Review requests are listed in section 12.

Labels used below: **[ticket]** is a claim copied from an older Linear ticket, not checked by a run. **[Unverified]** could not be checked by the author. **[Author's call]** is a choice the author made that is open to review.

## 1. Intent

Compare what a user sees in dSheet against Google Sheets, for the same actions, in a real browser. Every difference ends up in exactly one of three groups:

1. a dSheet bug, with its own ticket;
2. an intended difference, with the reason;
3. Google-only behaviour we do not plan to match.

Google Sheets is the oracle. The older Create/Modify tickets (TEC-2073, 2074, 2094, 2124, 2127 to 2132, 2144 to 2146) contain many `[Correct]` / `[Wrong]` notes from manual comparison. Those notes are hypotheses to check, never the expected result.

## 2. Goals, non-goals, anti-goals

Goals
- One command runs the cases on both sides and writes a report that marks each case SAME or DIFFERENT.
- Each difference is sorted into one of the three groups above, with a row in a checked-in registry.
- The suite README explains how to run it.
- Wave 1 (section 8) is complete and triaged before wave 2 starts.

Non-goals
- Fixing differences. Each bug gets its own ticket.
- Collaboration, two windows, speed, and YSheetStore checks. The existing legs cover those.
- Function-by-function behaviour (the TEC-2125 style audit and the 174-function gap list). Decided out for now. A few date functions appear in DATE-03 only to check that results display as dates.
- UI chrome: menu wording, modals, toasts, shortcuts, hover previews, the date picker, memory use. Section 8.5, added later, brings in the effect of keyboard shortcuts and proposes two narrow exceptions.

Anti-goals (the project fails even if it runs)
- Marking a difference "intended" or "Google-only" to turn a run green. Same rule as `e2e/README.md`.
- Treating a ticket's `[Correct]`/`[Wrong]` note as the expected value without a Google run.
- Any Google credential, token, profile, sheet ID or run output holding them reaching git.

## 3. Constraints

- Locale and time zone fixed on both sides. dSheet supports UK date format only (TEC-2124 comments [ticket]). Google test sheets are created with locale `en_GB` and time zone `UTC` via the API. Playwright contexts for the parity project use `locale: 'en-GB'`, `timezoneId: 'UTC'`. The existing `CONTEXT` has neither, so the parity project gets its own context and the existing suite is untouched.
- **dSheet side is the package demo**, `branch` build with the store **on** (`openNewSheet(page, 'branch', { store: true })`). The store is permanent now, so there is one dSheet leg and no store-off comparison. The deployed dsheets.new app was considered and dropped (too heavy: Privy login, on-chain saves, no `__dsheetRef` handle). dSheet sheets are **not saved**: each case runs in a throwaway browser context and is gone afterwards.
- Credentials live only in `e2e/.gsheets/` (git-ignored). Never in the repo or in results that are shared.
- No volatile functions (`TODAY`, `NOW`, `RAND`) in compared cells.
- Nothing is committed by this work unless the owner asks.

## 4. Approaches considered

| | Google writes | Google reads | Verdict |
|--|--|--|--|
| A | API only | API | cannot reproduce toolbar gestures; rejected as the only path |
| B | real UI (signed-in Chrome) | API | closest to users, heavier |
| C | real UI | CSV/XLSX download | loses alignment and some formats; rejected |

Chosen: **B with API typed input.** Typed values go through the API (`values.update`, `USER_ENTERED`). Toolbar gestures and clipboard actions go through the UI. Reading always goes through the API, so one reader serves every case.

Risk this creates: the API may parse a value differently from the UI typing it, especially once a format is on the cell. [Unverified] The suite therefore contains calibration case PAR-CAL-01 (section 7): the same inputs typed through the UI and through the API must read back identical. If they do not, every typed case switches to UI typing, with a one-line config change (`drive: 'ui'` default).

## 5. Setup

### 5.1 One-time

1. Test Google account, nothing else in it.
2. Google Cloud project with the Sheets API and Drive API on. OAuth client of type desktop app. Scopes: `spreadsheets` and `drive.file` [Author's call: narrowest that lets the suite create and trash its own sheets].
3. Consent once by hand. Refresh token saved to `e2e/.gsheets/token.json`.
4. `npm run gsheets:chrome` starts Chrome for Testing (the build Playwright bundles, no download) on port 9223. Sign in by hand with the same account (profile in `e2e/.gsheets/profile-cft`). `npm run gsheets:check` proves the attach and the sign-in work. The regular Chrome was tried first and refused the attach (`Browser.setDownloadBehavior: Browser context management is not supported`), so Chrome for Testing is used. Verified 2026-12-15: attach and sign-in pass.

### 5.2 Layout (new, all under `e2e/`)

```
gsheets/session.ts, connect.ts, launch-chrome.ts      exist
gsheets/auth.ts          OAuth client, refresh token load, never logs tokens
gsheets/api.ts           create sheet (en_GB, UTC), values.update, batchUpdate, get, trash
gsheets/read.ts          spreadsheets.get -> Snapshot (section 6)
gsheets/ui.ts            open sheet by id in attached Chrome, Name Box jump, type, toolbar, clipboard
parity/model.ts          ParityCase and ParityStep types
parity/names.ts          run counter and sheet names (section 5.5)
parity/clean.ts          trash a run's Google sheets
parity/dsheet-steps.ts   maps each step to the dSheet driver (existing ui/ helpers)
parity/google-steps.ts   maps each step to the Google driver (API for typed input, UI otherwise)
parity/cases/*.ts        one file per area (num, pct, dec, cur, date, paste, ...)
parity/run.spec.ts       runs every case on both sides, writes results
parity/registry.ts       loads PARITY.md rows
parity/normalize.ts      Google-side normaliser (extends read/normalize.ts)
parity/compare.ts        diff + classify
parity/report.ts         PARITY-SUMMARY.md
PARITY.md                registry of classified differences (checked in)
```

### 5.3 Commands

```
npm run parity               # all cases, both sides, then report
npm run parity -- --grep NUM # one area
npm run parity:report        # rebuild the report from the last run
npm run parity:clean -- 7    # trash run 7's Google sheets
npm run gsheets:chrome / gsheets:check   # already there
```

`parity` needs the `branch` demo build (`npm run build-targets`), as the existing suite does; the Google side needs no server. The `main` and `known-bad` builds are not needed.

### 5.4 Per-case lifecycle

1. Take the next sheet number and build the name (section 5.5). Create a fresh Google spreadsheet with that name through the API (`en_GB`, `UTC`), one per case. Its ID is kept in git-ignored results only.
2. Open a new dSheet in a fresh browser context (existing `openNewSheet`, branch, store on) and type the same name into the demo's title field.
3. Run the steps on both sides.
4. Wait until both sides are quiet (section 6.3), read both, build two snapshots.
5. Compare, classify, record. Take a dSheet screenshot and, for UI-driven cases, a Google screenshot.
6. Keep the Google sheet. It is not trashed at the end of a case, so it can be opened by hand. `parity:clean` removes a run's sheets on request.

### 5.5 Sheet names and manual checking

Every case uses one sheet per side, and both sides carry the same name (the dSheet one only for display and evidence file names, since it is not saved):

```
<run number> - <sheet number> - <date>        e.g.  007 - 012 - 2026-12-15
```

- Run number: the next integer, kept in `e2e/.gsheets/run-counter.json` (git-ignored). [Author's call] Padded to three digits so names sort in Drive. Two people running from different machines can collide on numbers; the date and account keep them apart in practice, and a shared counter is not planned unless that happens.
- Sheet number: the case's position in this run (1, 2, 3 ...), counted the same on both sides. [Author's call] Case IDs are not in the name because the format was specified without them. The report holds the table of name to case ID.
- Date: the day the run starts, `YYYY-MM-DD` in UTC.

Google: the name is the spreadsheet title (`properties.title`). It can be found in Drive by name. With the `drive.file` scope the suite only touches sheets it created.

dSheet: the demo has a title field (state `title`, default "Untitled", `demo/src/App.tsx`). The runner types the same name there, so every screenshot shows it, and uses it in the file names of the evidence kept for the case: `results/<run>/parity/<name>.png` (grid screenshot) and `<name>.dsheet.json` (the dSheet snapshot). **dSheet sheets are not saved** (decided): the browser context is discarded at the end of a case. To check a dSheet case by hand, open its Google sheet in Drive, and look at the screenshot and snapshot file with the same name, or rerun one case with `--grep` headed.

Reports: `PARITY-SUMMARY.md` lists case, sheet name and verdict, and has no Google IDs or URLs, so it can be shared. A second file, `LINKS.md`, in the same git-ignored results folder, holds the Google URLs for the person running the suite. Never shared, never committed.

## 6. Reading and comparing

### 6.1 What is compared per cell

Fields: `value`, `text` (what is displayed), `formula`, and the error. Errors are a text field, so a different error or a missing error is a text difference. Two extra fields because the old tickets care about them: `align` (horizontal alignment as shown) and `numberFormat`.

The existing `CellSnap` has `text`, `formula`, `value`, `style`. `align` and `numberFormat` are added to `CellSnap` and to the `diff.ts` field list, and kept out of the existing legs' comparison so nothing changes there. [Author's call]

### 6.2 Google cell to snapshot

| Snapshot field | From Google `CellData` |
|--|--|
| `text` | `formattedValue` |
| `formula` | `userEnteredValue.formulaValue`, else null |
| `value` | `effectiveValue` (number, string, bool); `errorValue` becomes its code string |
| `numberFormat` | `effectiveFormat.numberFormat` (type and pattern) |
| `align` | `effectiveFormat.horizontalAlignment` |
| `style` | not compared in wave 1 |

Use a `fields` mask and `ranges` so a read returns only the area the case touched. [Unverified] How Google reports "auto" alignment (unset versus the type default) is not known. This is a spike item: if the API cannot say, `align` is read from the UI instead, or dropped for Google.

### 6.3 Settling

Poll the read until two consecutive reads are identical, with a time cap. The dSheet side already has `readSettled`. A case that does not settle is BLOCKED, not different.

### 6.4 Normalisation (Google side and dSheet side to a common form)

- Formula: upper-case function names, one argument separator, drop a leading `=` duplication, sheet-name quoting.
- Errors: map Google error types and dSheet error text to one code set.
- Number formats: compare patterns after trimming equivalent forms (`0.00%` and `0.00%;...`), listing every mapping in unit tests.
- Number values: compare as numbers with exact equality except where a case sets a tolerance, and only for floating-point arithmetic cases.
- Empty: unset, null and empty string are one state, as the existing normaliser treats them.

Every normaliser rule needs a unit test. A rule is never added to make a difference vanish. If the same value is read differently, that is a representation fix; if the user would see a different thing, it is a difference.

### 6.5 Classification

Each difference becomes one registry row in `PARITY.md`:

```
| Case | Tab | Cell | Field | dSheet | Google | Class | Ref |
```

Class is one of: `bug` (Ref = ticket id), `intended` (Ref = reason), `google-only` (Ref = reason). A row matches only when case, cell, field and both values match exactly, the same way the suite's `CellExpectation` works today.

Verdicts per case:

| Verdict | Meaning |
|--|--|
| SAME | no difference |
| BUG | all differences are registry rows of class bug |
| INTENDED / GOOGLE-ONLY | all differences are registry rows of that class (mixed cases show the worst) |
| NEW | at least one difference with no registry row; the run fails until it is triaged |
| BLOCKED | a side could not run or settle; the reason is printed |

The report lists, per case: verdict, then each difference with both values and its class. A summary table counts cases per verdict. A run is "done" when NEW is zero.

### 6.6 Oracle checks

Two planted cases prove the comparator works, like the known-bad row today:
- PAR-ORC-01: the same typed value on both sides must be SAME.
- PAR-ORC-02: a different value typed on each side must be DIFFERENT in exactly that cell. If either result is wrong, no other verdict in the run counts.

## 7. Case model

```ts
type ParityStep =
  | { do: 'type';   at: string; text: string; drive?: 'api' | 'ui' }
  | { do: 'format'; at: string; kind: 'percent' | 'currency' | 'decimal+' | 'decimal-'
                    | 'number' | 'plain' | 'date' | 'clear-format' }
  | { do: 'fill';   from: string; to: string }
  | { do: 'copy';   at: string } | { do: 'paste'; at: string; mode?: 'normal' | 'values' }
  | { do: 'cross-paste'; from: 'dsheet' | 'gsheets'; range: string; to: string }
  | { do: 'edit';   at: string }   // enter edit mode, read the editor text

type ParityCase = {
  id: string; title: string; ticket: string;
  phase: 'create' | 'modify' | 'reuse';   // the TEC-2121 structure
  steps: ParityStep[];
  read: string[];                          // cell ranges to compare
  tolerance?: number;                      // floating-point cases only
}
```

Plain data, no Playwright code in the case, so the same list drives both sides. `parity/dsheet-steps.ts` and `parity/google-steps.ts` hold the two mappings. The dSheet mapping reuses existing helpers: `typeAt`, `setNumberFormat`, `alignH`, `dragFillTo`, `copySelection`, `pasteAt`, `undo`. [Unverified] There are no dSheet helpers yet for percent, decimal increase or decrease, or date-format buttons: those need adding to `ui/toolbar.ts`, with a probe in `probes/ui.probe.spec.ts` as the README asks.

Calibration case: PAR-CAL-01 types ten mixed inputs through the UI on both sides and then through the API, and checks Google UI and Google API reads are identical.

## 8. Existing cases and new cases

### 8.1 What exists

About 60 scenarios on `nk/ysheetstore-e2e`: EDIT-01..10, STR-01..12, HIST-01..06, TAB-01..06, FMT-01/04/05/06/07, RULE-01..05, FILE-01..06, plus concurrency and mixed (two windows). They compare dSheet against dSheet (builds and store modes). With the store now permanent, only their store-on leg is relevant to parity. Their steps are dSheet-only Playwright code, so they cannot run on Google as they are.

Reuse path: keep them as they are. For wave 2 and 3, re-express the relevant ones as `ParityCase` data next to the originals, so the dSheet half can be checked against the original. Do not rewrite all 60.

### 8.2 Wave 1: number, text, percentage, decimal, currency, dates, paste

Google expectations are not written here. A run decides them. Ticket notes only suggest what to look at.

**TEC-2132 Text and Number (phase: create, modify)**

| ID | Case | Notes |
|--|--|--|
| NUM-01 | Typed values of each kind: `12`, `12.50`, `-3`, `0012`, `1,234`, ` 7 `, `abc`, `12abc`, `TRUE`, `'123`, `=1+1` | value, text, align |
| NUM-02 | Text and number conversion: Plain text then type a number; Number then Plain text; `="10"+5`, `="Total: "&A1`, `=VALUE("100")`, `=TEXT(A1,"$#,###")` | ticket lists these as working |
| NUM-03 | Large numbers: 15, 16 and 20 digits typed; a product that exceeds 15 digits | ticket: Google does not use scientific notation for most |
| NUM-04 | Auto alignment: number right, text left, after changing type of an existing value | align |
| NUM-05 | Apply Number and Plain text formats to filled and empty cells, then retype | numberFormat, text |
| NUM-06 | Wrap, overflow, clip on long text and long numbers | text, align only; row height not compared in wave 1 |

**TEC-2129 Percentage**

| ID | Case |
|--|--|
| PCT-01 | Typed `5%`, `5.5%`, `-2%`, `50 %`, `5%%` |
| PCT-02 | Type `5`, then apply percent |
| PCT-03 | Apply percent to an empty cell, then type `5` |
| PCT-04 | Formulas over percent cells: `=A1+1`, `=A1*2`, `=A1+B1`, `=SUM(A1:A2)`, `56%+1` |
| PCT-05 | Decimal change on a percent cell, apply Number format, apply percent twice, edit-mode text |

**TEC-2130 Decimal**

| ID | Case |
|--|--|
| DEC-01 | Increase decimals one, two, three times on one cell; decrease past zero |
| DEC-02 | Range with different decimal counts, then increase: pad to longest? |
| DEC-03 | Rounding at display: `123.365` at 1 decimal; `0.5`, `1.5`, `2.5`, `-1.5` at 0 |
| DEC-04 | Edit mode shows the stored value after a format; removing the format shows the value |
| DEC-05 | Formula results: `=A1+A2` on decimal cells, `=0.1+0.2`, `=1/3`, a 16+ digit result |
| DEC-06 | Text then number in a decimal-formatted cell; drag-fill carrying the format |

**TEC-2131 Currency**

| ID | Case |
|--|--|
| CUR-01 | Typed `$5`, `£5`, `€5`, `5$`, `$1,234.5` |
| CUR-02 | Apply currency to empty then type; to filled; delete then retype; string then number |
| CUR-03 | Formulas over currency cells; mixed currencies |
| CUR-04 | Drag-fill and move carrying currency |

**TEC-2124 Dates (UK locale)**

| ID | Case |
|--|--|
| DATE-01 | Typed: `21/01/2026`, `1/2/26`, `21-Jan-2026`, `Jan 21 2026`, `21 January 2026`, `Mon 21 Jan 2026`, `2026-01-21`, `21/01/2026 14:30`; invalid: `31/02/2026`, `15/13/2026`; `29/02/2024` and `29/02/2025` |
| DATE-02 | Arithmetic: date + 1, date + 30 across month end, date minus date |
| DATE-03 | Date results display as dates: `DATE`, `EDATE`, `EOMONTH`, `WORKDAY`, `DATEVALUE`, `TEXT(d,"dd/mm/yyyy")` (no volatile functions) |
| DATE-04 | Drag-fill dates down across a month end and across 29 Feb 2024 |
| DATE-05 | Format change: date to Plain text; number to date; clear formatting keeps the type |
| DATE-06 | Date strings pasted (US order `03/21/2026` and UK order) |

**TEC-2073 Copy and paste**

| ID | Case |
|--|--|
| PST-01 | Internal copy and paste of values, formulas and formats; relative references move |
| PST-02 | Paste values only |
| PST-03 | Multi-line cell copy and paste |
| PST-04 | Tab and newline separated text into a range |
| PST-05 | HTML table pasted from outside |
| PST-06 | Google to dSheet: copy a range with number, percent, currency, date and text cells in Google, paste in dSheet |
| PST-07 | dSheet to Google: the reverse |
| PST-08 | Paste in normal mode versus in edit mode |
| PST-09 | Clipboard payload of a copy: `text/plain` exact, `text/html` table structure only |

**Calibration and oracle:** CAL-01, ORC-01, ORC-02 (section 6.6 and 7).

About 40 cases in total.

### 8.3 Wave 2: move, drag, insert depth, hyperlinks, remove duplicates

| Area | Tickets | Start from existing |
|--|--|--|
| Insert row and column carrying format, borders, merges, height, CF, validation | 2127 | STR-01, 02, 11, 12, RULE-01 |
| Move and drag, including a range reference dragged between its ends | 2144, 2145 | STR-08, 09 |
| Hyperlinks through move, insert and delete | 2128 | FMT-07 |
| Remove duplicates: header row, chosen columns, case, blanks, formula results, undo | 2146 | none |
| Undo and redo of the above | HIST | HIST-01..05 |
| Cross-tab references | TEC-3461 area list | TAB-02 |

### 8.4 Wave 3: import and export

CSV line endings, dates kept as dates, formulas without a double `=`, multi-line cells, trailing empty rows and columns, sheet size. From TEC-2094. Starts from FILE-01..06. Needs the Google download path on one side and the export reader on both.

### 8.5 Added areas: formulas, referencing, cell input, CF, validation, filter, sort

Added 2026-12-16. Test cases are not written yet. Ticket items are things to look at; a Google run decides what is correct.

| Area | Prefix | Tickets | Look at | Harness work needed | Start from existing |
|--|--|--|--|--|--|
| Formula interaction | `FML` | TEC-2123, TEC-2188, TEC-1820 | `#REF!` after deleting a referenced column, and cells that depend on it; `SUM` and other functions over text such as `2p`; line breaks in formulas; drag-fill that skips rows; cross-tab references by click, arrows and typing; formula bar against in-cell entry; when the suggestion list opens | key and click steps, delete row or column, more than one tab, suggestion list open or closed | STR-05, TAB-02 |
| Referencing shortcuts | `REF` | TEC-2140 | F4 cycling of `$`; references built with arrows, Shift, Cmd or Ctrl and click while editing; copy and cut-paste of absolute references; selection with Shift and Cmd or Ctrl arrows, and Select all | key and click steps, cut, read the active cell and selection | none |
| Cell input | `INP` | TEC-2074 | typing over a filled cell; Enter, Shift+Enter, Tab, Esc; Alt or Opt+Enter; Cmd or Ctrl arrows; double-click editing; undo and redo while editing and after formatting; formula bar editing | key and double-click steps, read the active cell, selection and editor text | EDIT-01..10, HIST-01..06 |
| Conditional formatting | `CF` | TEC-2141 | each condition type; which colour and text style each cell ends up with; rule order; edit and delete a rule; change its range; rules through copy-paste, format painter, insert, delete and export | Google driver and reader for rules; read the colours each side actually draws | RULE-01 |
| Data validation | `DV` | none yet | list, list from a range, checkbox, number, date and text rules; rejected and warned input; validation through copy, fill, insert and delete | Google driver and reader; more rule types in the dSheet helpers | RULE-02, RULE-04 |
| Filter | `FLT` | none yet (TEC-2138 covers owner and viewer, which is out of scope here) | create and remove; filter by value and by condition; hidden rows; formulas over filtered rows; typing, fill, copy and delete on a filtered range | Google driver and reader (basic filter, rows hidden by filter); filter by condition on dSheet | STR-06 |
| Sort | `SRT` | none yet | ascending and descending; numbers, text, dates, booleans and blanks together; header row; formulas inside and beside the range; formats, comments and rules moving with rows | sort step for both sides | STR-05, RULE-03 |

Notes:

- **Colours and text style are not compared today** (6.1). `CF` needs them. dSheet works out conditional colours when it draws the grid, so reading cell data is likely not enough. [Unverified]
- **Selection and suggestion list** are new compared fields. Section 2 rules UI chrome out; these two yes-or-no observations are a proposed exception for `FML`, `REF` and `INP`, to be confirmed when the cases are written. Menu wording, sizes, animation and styling stay out, and so do sidebar behaviours such as dragging it or a disabled button.
- **No Google equivalent:** TEC-2030 (datablock and livequery references). Not included.

## 9. Open items and risks

1. **Google sign-in.** Automated login may be blocked. Mitigation: manual sign-in in plain Chrome with attach over CDP, already set up. If the attach is blocked too, the UI half of the plan fails and only API-expressible cases remain. This is the first spike. [Unverified] for 2026 behaviour.
2. **API vs UI typing difference** (section 4). Settled by PAR-CAL-01.
2a. **Google sheets pile up.** About 40 per run, kept on purpose. `parity:clean` is the only removal path, and sheets go to trash, not permanent delete.
3. **Alignment from the API** (section 6.2). Settled by a spike on one cell.
4. **Terms of use.** The author could not confirm whether scripted use of the Sheets UI is allowed. Read Google's terms before the first UI run.
5. **API quotas.** One sheet per case with batched reads keeps requests low. Current per-minute limits are not verified.
6. **Google changes over time.** Every report records the run date and the Google locale and time zone, so a difference can be rechecked later.
7. **Toolbar drift.** Google's toolbar labels can change. UI selectors live in `gsheets/ui.ts` only, with a probe like `ui.probe.spec.ts`.
8. **dSheet toolbar helpers** for percent, decimals and date format do not exist yet.
9. **Ticket claims are stale.** Most of these tickets are On Prod. Many `[Wrong]` notes have been fixed since. That is why they are hypotheses.

### 9.1 Spike results (2026-12-16, runs 001 and 003)

`npm run parity -- --grep "ORC|CAL|PCT-01"`, Google locale `en_GB`, time zone `Etc/UTC`. Run 001: all four NEW and the oracle broken, because the dSheet reader reported `align` only when set on the cell. Run 003, after the reader change below: oracle sound (ORC-01 SAME, ORC-02 NEW in A1 only), CAL-01 and PCT-01 NEW. Nothing was added to `PARITY.md` or to the normaliser.

| Item | Result |
|--|--|
| 1, sign-in | The attach to Chrome for Testing worked with the existing sign-in. |
| 2, API vs UI typing | CAL-01's ten inputs read identical. A one-off check of `50 %`, `5%%`, `5.5%` and `-2%` also read identical. API typing stays the default. |
| 3, alignment | The API reports effective alignment: number right, text left, boolean center. |

**`align` (fixed in the reader).** `read/normalize.ts` now reports the alignment the grid draws: `ht` when set, else number-like right and the rest left, copied from `normalizedCellAttr` in `src/sheet-engine/core/modules/cell.ts`. The copy has to follow that function if it changes. It does not cover the grid drawing an overflowing number from the left in a narrow column (look at this for NUM-03 and NUM-06).

Open before triage:

- **Number stored as text.** For typed `12`, `12.50`, `-3` and `1` dSheet's stored value is the string `"12"` and so on (`0012`, `1,234` are numbers). The cell looks the same. [Unverified] whether a formula such as `ISNUMBER` can tell.
- **`dd/MM/yyyy` vs `dd/mm/yyyy`.** Same displayed text, different pattern spelling.
- **Differences a user can see:** `TRUE` is drawn left in dSheet and centre in Google; typed `5.5%` shows `5.5%` in dSheet and `5.50%` in Google; typed `50 %` is the number 0.5 in dSheet and text in Google.

## 10. Build order

1. Spike: one sheet, `typed 5%` on both sides, read both, diff. Answers items 1, 2, 3 above.
2. Calibration and oracle cases; Google reader with unit tests for the mapping and normaliser.
3. `ParityCase` model, step mapping, runner, report, `PARITY.md`, `npm run parity`.
4. NUM, PCT, DEC, CUR, DATE, PST in that order, triaging each area before the next.
5. README section.
6. Wave 2, then wave 3.

Done for TEC-3461: the command, the registry and the README exist; wave 1 has zero NEW; every difference found is classified; each bug has its own ticket.

## 11. Left to the builder

Exact normalisation tables, the wait cap for settling, tolerance values, and how the Name Box jump and toolbar clicks are done on Google, within the rules above.

## 12. Review requests

Questions where a second opinion would change what gets built:

1. **API typing for wave 1.** Typed input goes through the Sheets API (`USER_ENTERED`) rather than UI typing. The calibration case (CAL-01) checks they agree, but is it acceptable to rely on the API for typed input if CAL-01 passes?
2. **Comparing alignment.** `align` is compared because the old tickets care about it, but the API may not report Google's "auto" alignment. If it cannot, is comparing `text` only for those cases acceptable, or should alignment be read from the UI?
3. **Test account scope.** `drive.file` (only sheets the suite creates). Is a dedicated Google account for this, with no other data, acceptable to the team?
4. **Classification authority.** Marking a difference `intended` or `google-only` needs a product decision. Who signs those rows off, and should that be recorded in `PARITY.md`?
5. **Sheet clutter.** About 40 Google sheets per full run, kept by design for manual checks. Is a retention rule (for example trash after 14 days) wanted, beyond the manual `parity:clean`?
6. **Google terms of use.** Scripted use of the Sheets UI with a test account: does anyone need to check this before the first UI run?
7. **Wave order.** Wave 1 (formats, dates, paste), then wave 2 (insert, move, drag, hyperlinks, remove duplicates), then wave 3 (import and export). Is that the right order?
