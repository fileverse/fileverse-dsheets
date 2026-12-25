# dSheet vs Google Sheets: end-to-end parity setup

This folder runs the **same case on dSheet and on Google Sheets**, reads both
results back and reports every difference. Google Sheets is the reference.

It holds the harness only. There are no feature test cases yet, only the three
self-checks (`ORC-01`, `ORC-02`, `CAL-01`) that prove the harness itself works.

Full usage, rules and triage steps are in
[parity/README.md](parity/README.md). Goals and the case inventory are in
[../docs/parity/gsheets-parity.md](../docs/parity/gsheets-parity.md) and
[../docs/parity/test-cases.md](../docs/parity/test-cases.md).

## How a case runs

A case is plain data: steps ("type `5` in A1", "apply currency") and the cell
ranges to compare. One definition drives both products.

1. A new Google spreadsheet is created through the Sheets API (locale `en_GB`,
   time zone UTC).
2. A new dSheet opens in Playwright, from a build of this checkout, with the
   sheet store on (`?store=1`).
3. The steps run on both sides, dSheet first, then Google.
4. Each side is read until two reads in a row match.
5. The snapshots are normalised, compared and matched against
   [PARITY.md](PARITY.md), the registry of classified differences.

Cases run one at a time: both sides share one browser and one clipboard.
Running the two sides at the same time is not done; it would break the
copy/paste steps.

## Setup (once per machine)

All commands run in `e2e/`.

```bash
npm ci
```

```bash
npx playwright install chromium
```

### Google account

1. Use a test Google account that holds nothing else.
2. In a Google Cloud project, enable the **Sheets API** and the **Drive API**.
   Set up the OAuth consent screen and add the test account as a test user.
   Create an OAuth client of type **Desktop app**.
3. Create `e2e/.gsheets/token.json` (mode 600) with the client's values:

   ```json
   { "client_id": "...", "client_secret": "..." }
   ```

4. Start the test browser and sign in to the test account in it by hand:

   ```bash
   npm run gsheets:chrome
   ```

5. Grant access. Tick **both** permission boxes (Sheets and Drive). This adds
   `refresh_token` to `token.json`:

   ```bash
   npm run gsheets:consent
   ```

6. Check the attach and the sign-in:

   ```bash
   npm run gsheets:check
   ```

While the OAuth app is in testing mode the refresh token may expire after
7 days. Run `gsheets:consent` again if the API refuses it.

`e2e/.gsheets/` (token, browser profile, run counter) and `e2e/results/` (which
holds sheet URLs) are git-ignored. Never print or commit a token, a sheet ID or
a sheet URL.

## Commands

| Command | Does |
|--|--|
| `npm run build-targets` | builds the dSheet demo from this checkout; needed after **any** change outside `e2e/` |
| `npm run gsheets:chrome` | starts the signed-in test browser |
| `npm run gsheets:consent` | one-time Google consent, saves the refresh token |
| `npm run gsheets:check` | checks the browser attach and the API sign-in |
| `npm run parity` | all cases, then the summary |
| `npm run parity -- --grep "ORC\|AREA-0"` | one area; **always include `ORC`** |
| `npm run parity:bugs` | runs the cases, then writes the new differences as bug records to `../docs/parity/bugs/run-<n>.md` |
| `npm run parity:report` | rebuilds the last summary (`-- 3` for run 3) |
| `npm run parity:clean -- 3` | moves run 3's Google sheets to the trash |
| `npm run unit` | unit tests, no browser |
| `npm run typecheck` | TypeScript check |

Lint from the repository root:

```bash
npx eslint e2e --ext ts
```

## Reading a run

Results are in `results/<run>/parity/`. Open `PARITY-SUMMARY.md` first.

| Verdict | Meaning |
|--|--|
| SAME | no difference |
| BUG / INTENDED / GOOGLE-ONLY | every difference has a row in `PARITY.md` with that class |
| NEW | a difference has no row; it needs triage |
| BLOCKED | a side could not run or settle; the reason names the step |

The planted cases tell you whether to trust a run:

| Case | Expected |
|--|--|
| `ORC-01` | SAME. If not, the summary says `ORACLE BROKEN`; ignore the run |
| `ORC-02` | NEW in A1 only. This NEW is expected in every run |
| `CAL-01` | the read after typing by UI equals the read after typing by API. Its own dSheet-vs-Google differences are real findings, not harness faults |

First check of this setup (run 2): `ORC-01` and `ORC-02` passed. `CAL-01`
reported API and UI typing as equal, and four dSheet-vs-Google differences
(`12`, `12.5`, `-3` stored as text in dSheet; `TRUE` aligned left in dSheet,
centred in Google). They are not yet triaged or in `PARITY.md`.

## Layout

```
e2e/
  README.md            this file
  PARITY.md            registry of classified differences (empty)
  package.json         scripts above; Playwright, tsx, TypeScript only
  playwright.config.ts projects: unit, gsheets, parity
  targets.ts           the one build target ("branch", port 5102)
  global-setup.ts      stops the run if the build is stale
  run-dir.ts           results folder per run
  scripts/             build-targets, serve, build staleness checks
  parity/              cases, steps for both sides, compare, report, CLI
    cases/index.ts     case list; only the ORC and CAL self-checks
  gsheets/             Google auth, API, reader, UI selectors, Chrome launch
  ui/                  dSheet UI helpers (grid, toolbar, clipboard, edit, ...)
  read/                dSheet reader, snapshot types, diff
  fixtures/            browser context and a fixed price stub
```

## Scope

Included: everything a parity run needs. Not included: feature case files,
build-against-build or collaboration scenarios, and file import/export readers.
Only one dSheet build is made, from this checkout (`targets.ts`).

Outside `e2e/`: `.gitignore` ignores `e2e/node_modules`, `.targets`, `results`
and `.gsheets`, and `vite.config.ts` keeps vitest out of `e2e/**`.

## Adding cases

1. Write the unit test first (`parity/<area>.unit.ts`; copy `oracle.unit.ts`).
2. Write `parity/cases/<area>.ts` and spread it into `parity/cases/index.ts`.
3. `npm run unit`, `npm run typecheck`, ESLint.
4. `npm run parity -- --grep "ORC|<AREA>-0"`.
5. Triage every NEW difference by hand into `PARITY.md`.

Details and rules: [parity/README.md](parity/README.md).
