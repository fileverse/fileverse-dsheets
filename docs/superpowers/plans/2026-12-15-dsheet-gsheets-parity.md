# dSheet vs Google Sheets parity suite: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command runs the wave 1 cases (number/text, percent, decimal, currency, dates, paste) on dSheet and Google Sheets, and writes a report that marks each case SAME or DIFFERENT with every difference classified.

**Architecture:** Cases are plain data (`ParityCase`). Two drivers map each step: dSheet through the existing `e2e/ui` helpers on the demo (store on), Google through the Sheets API for typed input and the attached Chrome for toolbar and clipboard gestures. Both sides read into the existing `Snapshot` shape (Google through the API), a normaliser aligns them, `diffSnapshots` finds differences, and a registry (`PARITY.md`) classifies them.

**Tech Stack:** Playwright 1.58 and TypeScript in `e2e/`, `tsx`, Node `fetch` for the Google REST API (no new dependency), exceljs already present.

**Spec:** `docs/superpowers/specs/2026-12-15-dsheet-gsheets-parity-design.md`

## Global Constraints

- Work on branch `nk/ysheetstore-e2e`, in the repo, no worktrees. **Never commit or stage.** Each task ends with a checkpoint: list changed files and give a suggested commit message; the user commits.
- dSheet side: package demo, `branch` build, store on (`openNewSheet(page, 'branch', { store: true })`). dSheet sheets are not saved.
- Google sheets are created with locale `en_GB` and time zone `UTC`; Playwright parity contexts use `locale: 'en-GB'`, `timezoneId: 'UTC'`. The existing `CONTEXT` is not changed.
- Sheet name on both sides: `<run, 3 digits> - <sheet, 3 digits> - <YYYY-MM-DD UTC>`, e.g. `007 - 012 - 2026-12-15`.
- Google scopes: `spreadsheets` and `drive.file`. No new npm dependency.
- Secrets (tokens, profile, sheet IDs, URLs) only under git-ignored `e2e/.gsheets/` and `e2e/results/`. Never in logs, `PARITY-SUMMARY.md`, or the repo. `LINKS.md` holds URLs and stays in results.
- No volatile functions (`TODAY`, `NOW`, `RAND`) in compared cells.
- Every normaliser rule and mapper has a unit test (`*.unit.ts`, `npm run unit`). Never add a normaliser rule or registry row only to turn a run green.
- After any change: `npm run unit`, `npm run typecheck`, and `npx eslint e2e --ext ts` from the repo root all pass.

## Review Focus

Inputs and conditions the spec implies that no case in section 8 tests directly. Each has its test in the owning task.

1. A Google sheet that comes back with a locale other than `en_GB` or a time zone other than `UTC`: the run must stop, not compare (Task 3).
2. A case that never settles on either side: verdict BLOCKED with a reason, never DIFFERENT (Task 9).
3. A token or sheet ID reaching a log line, the summary, or an error message (Tasks 3 and 7).
4. Invalid dates typed (`31/02/2026`, `15/13/2026`): both sides show text; an empty-string versus null cell must not count as a difference (Tasks 4 and 5).
5. Two registry rows that could match the same difference, or a row whose values no longer match (stale): the report names them instead of hiding them (Task 6).

## File structure

New, under `e2e/`: `gsheets/auth.ts`, `gsheets/api.ts`, `gsheets/read.ts`, `gsheets/ui.ts`, `parity/names.ts`, `parity/model.ts`, `parity/normalize.ts`, `parity/compare.ts`, `parity/registry.ts`, `parity/report.ts`, `parity/dsheet-steps.ts`, `parity/google-steps.ts`, `parity/run.spec.ts`, `parity/clean.ts`, `parity/cases/{oracle,num,pct,dec,cur,date,paste}.ts`, `PARITY.md`. Modified: `read/types.ts`, `read/normalize.ts`, `read/diff.ts`, `ui/toolbar.ts`, `playwright.config.ts`, `package.json`, `README.md`. Added with the attach fix (Chrome for Testing, port 9223): `gsheets/session.ts`, `connect.ts`, `launch-chrome.ts`, `login.gsheets.spec.ts`. Task 1 is done (commit `350ef27`).

---

### Task 1: Snapshot gets `align` and `numberFormat`

**Files:** Modify `e2e/read/types.ts`, `e2e/read/normalize.ts`, `e2e/read/diff.ts`; Test `e2e/read/normalize.unit.ts`, `e2e/read/diff.unit.ts`.

**Interfaces:**
- Produces: `CellSnap` gains optional `align?: 'left' | 'center' | 'right'` and `numberFormat?: string`. `diffSnapshots(a: Snapshot, b: Snapshot, opts?: { cellFields?: readonly CellField[] }): DiffEntry[]` where `CellField = 'text' | 'formula' | 'value' | 'style' | 'align' | 'numberFormat'`; default is the existing four, so existing legs do not change.

- [ ] **Step 1: Failing tests.** In `normalize.unit.ts`: `cellSnap({ v: 5, m: '5', ht: 2 })` has `align: 'right'`, `ht: 1` gives `'left'`, `ht: 0` gives `'center'`; `cellSnap({ v: 0.05, m: '5.00%', ct: { fa: '0.00%', t: 'n' } })` has `numberFormat: '0.00%'`; `fa: 'General'` gives no `numberFormat`. In `diff.unit.ts`: two snapshots differing only in `align` produce no entries by default and one `align` entry with `{ cellFields: ['align'] }`.
- [ ] **Step 2:** Run `npm run unit -- -g "align|numberFormat"`; expect FAIL.
- [ ] **Step 3:** Implement in `cellSnap` (Luckysheet `ht`: 0 center, 1 left, 2 right; [Unverified], the probe in Task 8 confirms) and in `diffSnapshots`.
- [ ] **Step 4:** Run `npm run unit`; expect all pass (existing 115 plus new).
- [ ] **Step 5: Checkpoint.** Suggested message: `test(e2e): add align and numberFormat to the cell snapshot`.

---

### Task 2: Run and sheet naming

**Files:** Create `e2e/parity/names.ts`; Test `e2e/parity/names.unit.ts`.

**Interfaces:**
- Produces: `nextRun(file: string): number` (reads and increments `{ "run": n }` in the JSON file, creating it at 1), `sheetName(run: number, sheet: number, date: Date): string`, `utcDate(d: Date): string`.

- [ ] **Step 1: Failing tests.** `sheetName(7, 12, new Date('2026-12-15T23:30:00Z'))` equals `'007 - 012 - 2026-12-15'`; a date at `2026-12-15T00:10:00+05:30` gives the UTC day `2026-12-14`; `nextRun` on a missing file returns 1 then 2; a corrupt file throws a message naming the file.
- [ ] **Step 2:** Run it; FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Checkpoint.** `test(e2e): add parity sheet naming`.

---

### Task 3: Google API client (auth and requests)

**Files:** Create `e2e/gsheets/auth.ts`, `e2e/gsheets/api.ts`; Test `e2e/gsheets/api.unit.ts`.

**Interfaces:**
- `auth.ts`: `accessToken(fetchFn?: typeof fetch): Promise<string>` reads `e2e/.gsheets/token.json` (`client_id`, `client_secret`, `refresh_token`) and exchanges it; `redact(text: string): string` removes any token, client secret or 40+ character id-like string.
- `api.ts` (pure builders, unit-tested): `createBody(title: string)` giving `properties: { title, locale: 'en_GB', timeZone: 'UTC' }`; `typeBody(range: string, values: string[][])` with `valueInputOption: 'USER_ENTERED'`; `percentFormatRequest(range)`, `numberFormatRequest(range, type, pattern)`. Network wrappers: `createSheet(title): Promise<{ id: string; locale: string; timeZone: string }>`, `typeValues(id, range, values)`, `getGrid(id, ranges): Promise<GridSheet[]>`, `trash(id)`.

- [ ] **Step 1: Failing tests.** `createBody('007 - 001 - 2026-12-15')` has locale `en_GB`, time zone `UTC`. `typeBody` uses `USER_ENTERED`. `createSheet` with a mocked `fetch` that returns `locale: 'en_US'` throws `Error` containing `en_GB` (Review Focus 1). `redact` removes a sample access token and the client secret from a string, and an error thrown by `accessToken` on a 401 does not contain either (Review Focus 3).
- [ ] **Step 2:** FAIL. **Step 3:** Implement with `fetch` against `sheets.googleapis.com/v4` and `drive` v3 (`trash` is `PATCH {trashed: true}`). Wrappers take an injectable `fetchFn` for tests. **Step 4:** PASS.
- [ ] **Step 5: Checkpoint.** `test(e2e): add Google Sheets API client for the parity suite`.

---

### Task 4: Read a Google grid into a Snapshot

**Files:** Create `e2e/gsheets/read.ts`; Test `e2e/gsheets/read.unit.ts`.

**Interfaces:**
- Consumes: Task 1 `CellSnap`, `a1` from `read/normalize.ts`.
- Produces: `snapshotFromGrid(sheets: GridSheet[]): Snapshot`, where `GridSheet` is `{ properties: { title: string }, data: { startRow?: number; startColumn?: number; rowData?: { values?: CellData[] }[] }[] }` as `spreadsheets.get` returns it with a `fields` mask.

- [ ] **Step 1: Failing tests** with fixtures shaped like API output: cell `5%` typed gives `text '5%'`, `value 0.05`, `formula null`, `numberFormat '0.00%'` or the reported pattern, `align` from `effectiveFormat.horizontalAlignment`; a formula cell gives `formula '=A1+1'`; `effectiveValue.errorValue.type: 'DIVIDE_BY_ZERO'` gives `text '#DIV/0!'`; a cell with `formattedValue: ''` and one with no `effectiveValue` both give no snapshot entry (Review Focus 4); `startRow: 2, startColumn: 1` addresses `B3`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement per the spec table (6.2); error type map covers `ERROR`, `NULL_VALUE`, `DIVIDE_BY_ZERO`, `VALUE`, `REF`, `NAME`, `NUM`, `N_A`, `LOADING`. **Step 4:** PASS.
- [ ] **Step 5: Checkpoint.** `test(e2e): read a Google grid into a snapshot`.

---

### Task 5: Cross-side normaliser

**Files:** Create `e2e/parity/normalize.ts`; Test `e2e/parity/normalize.unit.ts`.

**Interfaces:**
- Produces: `normalizeForParity(snap: Snapshot): Snapshot`.

- [ ] **Step 1: Failing tests**, one per rule: formula function names upper-cased and `;` argument separators turned into `,`; `'#N/A'` and `'#N/A!'` forms equal; number format `0.00%` equals itself and `General` equals unset; a cell with `text ''` equals no cell; a number value `0.1+0.2` is not rounded (exact compare); two snapshots of `31/02/2026` typed as text on both sides produce equal output (Review Focus 4).
- [ ] **Step 2:** FAIL. **Step 3:** Implement rules only for these cases. **Step 4:** PASS.
- [ ] **Step 5: Checkpoint.** `test(e2e): add the cross-side snapshot normaliser`.

---

### Task 6: Case model, registry, comparison and report

**Files:** Create `e2e/parity/model.ts`, `compare.ts`, `registry.ts`, `report.ts`, `e2e/PARITY.md` (header and empty table); Test `compare.unit.ts`, `registry.unit.ts`, `report.unit.ts`.

**Interfaces:**
- `model.ts`: `ParityStep` and `ParityCase` exactly as the spec section 7; `parityCase(partial)` helper that defaults `phase` to `'create'`.
- `registry.ts`: `type RegistryRow = { case: string; tab: string; cell: string; field: CellField; dsheet: Scalar; google: Scalar; class: 'bug' | 'intended' | 'google-only'; ref: string }`; `parseRegistry(markdown: string): RegistryRow[]` (throws on an unknown class or an empty `ref`).
- `compare.ts`: `type CaseVerdict = 'SAME' | 'BUG' | 'INTENDED' | 'GOOGLE-ONLY' | 'NEW' | 'BLOCKED'`; `compareCase(id: string, dsheet: Snapshot, google: Snapshot, rows: RegistryRow[]): { verdict: CaseVerdict; diffs: ClassifiedDiff[]; stale: RegistryRow[]; ambiguous: DiffEntry[] }`, using `diffSnapshots(..., { cellFields: ['text','formula','value','align','numberFormat'] })`.
- `report.ts`: `renderSummary(rows: CaseResult[]): string` with a count table and one section per non-SAME case; the summary contains no sheet IDs or URLs.

- [ ] **Step 1: Failing tests.** No differences gives `SAME`. A difference with an exact registry row gives that row's class. A difference with no row gives `NEW`. Mixed `BUG` and `INTENDED` gives the worst (`BUG`). A row that matches no difference is returned in `stale`. Two rows matching one difference put it in `ambiguous` (Review Focus 5). `parseRegistry` rejects a row with class `maybe`. `renderSummary` of results that include a Google URL string does not output it.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Checkpoint.** `test(e2e): add parity case model, registry, comparison and report`.

---

### Task 7: dSheet step driver

**Files:** Create `e2e/parity/dsheet-steps.ts`; Modify `e2e/ui/toolbar.ts` (add `applyPercent`, `decimalMore`, `decimalLess`, `setDateFormat`); Modify `e2e/probes/ui.probe.spec.ts` (probe each new helper on the branch build with the store on).

**Interfaces:**
- Consumes: `typeAt`, `setNumberFormat`, `alignH`, `dragFillTo`, `copySelection`, `pasteAt`, `undo`, `readSettled`.
- Produces: `runDsheetSteps(page: Page, steps: ParityStep[]): Promise<void>` mapping every `ParityStep` (`type`, `format`, `fill`, `copy`, `paste`, `cross-paste`, `edit`); `readDsheet(page: Page, ranges: string[]): Promise<Snapshot>` through the existing settled reader.

- [ ] **Step 1:** Write the probes first: a probe per toolbar helper that applies it to a typed `5` and expects the cell text to change (`5` then percent gives `500%`, per the demo; whatever it gives is recorded, the probe only asserts the text changed).
- [ ] **Step 2:** Run `npx playwright test --project=probe probes/ui.probe.spec.ts`; expect FAIL on the new probes.
- [ ] **Step 3:** Implement the helpers by looking up the toolbar keys the demo exposes (`toolbarButton(page, key)`; read the demo toolbar markup for the keys). Confirm the Luckysheet `ht` mapping from Task 1 with one probe assertion.
- [ ] **Step 4:** Probes pass. **Step 5: Checkpoint.** `test(e2e): drive percent, decimal and date format on the dSheet side`.

---

### Task 8: Google step driver

**Files:** Create `e2e/gsheets/ui.ts`, `e2e/parity/google-steps.ts`; Test `e2e/gsheets/probe.gsheets.spec.ts`.

**Interfaces:**
- `ui.ts`: `openGoogleSheet(page: Page, id: string): Promise<void>`, `gotoCellG(page, ref)` (Name Box), `typeAtG(page, ref, text)`, `applyFormatG(page, kind)`, `copyG`, `pasteG`, `readClipboard(page): Promise<{ text: string; html: string }>`. All selectors live only in this file.
- `google-steps.ts`: `runGoogleSteps(ctx: { page: Page; id: string }, steps: ParityStep[]): Promise<void>`. A `type` step with `drive !== 'ui'` goes through `typeValues`; every other step uses the UI; `readGoogle(id: string, ranges: string[]): Promise<Snapshot>` through `getGrid` and `snapshotFromGrid`.

- [ ] **Step 1:** Probe spec (needs Chrome from `npm run gsheets:chrome`, signed in): creates a sheet, types `5` through the UI and `6` through the API in two cells, reads both through the API, expects `5` and `6`. Also asserts alignment can or cannot be read for a typed number; record the result in the spec's open items.
- [ ] **Step 2:** Run `npm run gsheets:check` style command for this spec; expect FAIL before implementation.
- [ ] **Step 3:** Implement. Jump to a cell through the Name Box input; copy and paste use the keyboard with clipboard permissions.
- [ ] **Step 4:** Probe passes. **Step 5: Checkpoint.** `test(e2e): drive Google Sheets for the parity suite`.

---

### Task 9: Runner, oracle cases and the first spike

**Files:** Create `e2e/parity/run.spec.ts`, `e2e/parity/cases/oracle.ts`; Modify `e2e/playwright.config.ts` (add `parity` project, `testMatch: /parity\/run\.spec\.ts$/`, `retries: 0`, `locale: 'en-GB'`, `timezoneId: 'UTC'`, long timeout), `e2e/package.json` (`parity`, `parity:report`, `parity:clean`); Create `e2e/parity/clean.ts`; Test `e2e/parity/oracle.unit.ts`.

**Interfaces:**
- Consumes: Tasks 2 to 8.
- Produces: `runCase(c: ParityCase, ctx): Promise<CaseResult>` which creates both sheets with the name, runs the steps on both sides, waits until two consecutive reads match on each side (cap `SETTLE_MS = 30_000`, a cap exceeded gives verdict `BLOCKED` with the reason; Review Focus 2), compares, writes `<name>.png`, `<name>.dsheet.json` and `LINKS.md` entries under `results/<run>/parity/`. `ORC-01` types `abc` in `A1` on both sides; `ORC-02` types `1` on dSheet and `2` on Google.

- [ ] **Step 1: Failing unit test** `oracle.unit.ts`: `ORC-01` run through `compareCase` on two identical snapshots is `SAME`; `ORC-02` on differing ones is `NEW` for exactly cell `A1`; a run whose oracle verdicts are wrong is flagged `ORACLE BROKEN` by `renderSummary`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement runner and `clean` (`parity:clean -- <run>` trashes that run's Google sheets using the IDs in its `LINKS.md`; it prints names, not IDs). A settle-timeout test with a fake reader that never stabilises returns `BLOCKED`.
- [ ] **Step 4: Spike.** Run `npm run parity -- --grep "ORC|CAL|PCT-01"` with the real accounts. Record in the spec's open items what happened to: sign-in, API typing against UI typing (`CAL-01`, a case typing ten mixed inputs through both paths on Google, expecting identical reads), and alignment reading. **Stop here and tell the user the results before Task 10.**
- [ ] **Step 5: Checkpoint.** `test(e2e): add the parity runner and oracle cases`.

---

### Tasks 10 to 15: Wave 1 cases, one task per area

Each task creates `e2e/parity/cases/<area>.ts` exporting `ParityCase[]` with the IDs, steps and read ranges from spec section 8.2, then runs the area, triages, and ends with a checkpoint. In each task:

- [ ] **Step 1:** Unit test `<area>.unit.ts`: every case has a unique `id`, a `ticket`, a non-empty `read`, and only uses volatile-free formulas (assert no `TODAY(`, `NOW(`, `RAND`).
- [ ] **Step 2:** FAIL. **Step 3:** Write the cases. **Step 4:** PASS.
- [ ] **Step 5:** Run `npm run parity -- --grep "<AREA>"`.
- [ ] **Step 6: Triage** every `NEW`: first check it is not a test fault or representation issue (fix the step or normaliser with a test), then add a `PARITY.md` row (`bug` with a new ticket id, `intended` with the reason from the old ticket or the user, or `google-only`). Ask the user before adding `intended` or `google-only`.
- [ ] **Step 7: Checkpoint** with the area's suggested message.

| Task | Area | IDs | Notes |
|--|--|--|--|
| 10 | `num.ts` | NUM-01..06 | alignment cases need Task 8's alignment finding; if Google cannot report it, compare `text` only and say so in the report |
| 11 | `pct.ts` | PCT-01..05 | PCT-02/03 use `format` after and before `type` |
| 12 | `dec.ts` | DEC-01..06 | |
| 13 | `cur.ts` | CUR-01..04 | |
| 14 | `date.ts` | DATE-01..06 | UK locale; `31/02/2026` and `15/13/2026` in DATE-01 |
| 15 | `paste.ts` | PST-01..09 | PST-06/07 use `cross-paste` through the clipboard; PST-09 compares `text/plain` exactly and `text/html` by table structure only |

---

### Task 16: README and finish

**Files:** Modify `e2e/README.md`; Test none (documentation), verify by following it.

- [ ] **Step 1:** Add a "Google Sheets parity" section: one-time setup (spec 5.1), `npm run gsheets:chrome`, `npm run parity`, `parity:report`, `parity:clean`, how to read `PARITY-SUMMARY.md`, where names and `LINKS.md` live, and the three classes.
- [ ] **Step 2:** On a clean checkout state, follow the section from the top; every command works as written.
- [ ] **Step 3:** Full `npm run parity`; expect zero `NEW`, oracle OK, and every `bug` row naming a real ticket.
- [ ] **Step 4: Checkpoint.** `docs(e2e): document the Google Sheets parity suite`.

---

### Tasks 17 to 23: added areas, one task per area

Spec section 8.5. Added 2026-12-16; cases, steps and new compared fields are not designed yet. Each task writes the cases, adds the harness work its row lists (unit test first), runs them, triages, and records the bugs, as in Tasks 10 to 15.

| Task | Area | File | Tickets |
|--|--|--|--|
| 17 | Sort | `cases/srt.ts` | none yet |
| 18 | Referencing shortcuts | `cases/ref.ts` | TEC-2140 |
| 19 | Formula interaction | `cases/fml.ts` | TEC-2123, TEC-2188, TEC-1820 |
| 20 | Cell input | `cases/inp.ts` | TEC-2074 |
| 21 | Filter | `cases/flt.ts` | none yet |
| 22 | Data validation | `cases/dv.ts` | none yet |
| 23 | Conditional formatting | `cases/cf.ts` | TEC-2141 |

The order is a suggestion: least new harness work first.

---

## Self-review

- **Spec coverage:** setup (5.1 to 5.5) is Tasks 3, 8, 9 and 16; reading and comparing (6.1 to 6.6) is Tasks 1, 4, 5, 6 and 9; case model (7) is Task 6; wave 1 (8.2) is Tasks 10 to 15; waves 2 and 3 are out of this plan, as the spec orders. The open-items spikes are Tasks 8 and 9.
- **Types:** `CellField`, `CellSnap.align`, `numberFormat`, `ParityStep`, `RegistryRow` and `CaseVerdict` are each defined once and used with the same names later.
- **Proportion:** about the spec's length; bodies are left to the implementer.
