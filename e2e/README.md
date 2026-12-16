# dSheet end-to-end suite

Runs the demo app in a real browser and compares builds and modes. For the
comparison with Google Sheets, see [parity/README.md](parity/README.md).

    cd e2e
    npm ci
    npx playwright install chromium
    npm run build-targets      # builds main, branch and known-bad demos
    npm test                   # one-window scenarios
    npm run test:collab        # two-window scenarios (needs demo/.env)
    npm run summary            # writes results/<run>/SUMMARY.md

Each test command writes to its own run folder under `results/`. For one
SUMMARY that covers a full run, share a folder:

    export E2E_RUN_DIR="$PWD/results/$(date +%Y-%m-%d-%H-%M)-full"
    npm test
    npm run test:collab
    npm run summary -- "$E2E_RUN_DIR"

Notes:

- Rerun `npm run build-targets` after changing anything outside `e2e/`. A run
  refuses to start while the branch build does not match the checkout.
- `main` is the merge-base with `origin/main`. Set `E2E_MAIN_REF` to compare
  against another commit.
- The known-bad row in SUMMARY must read ORACLE OK. If it does not, no other
  verdict in that run means anything.
- `npm run probe` runs the step-one probes. The size probe sends a sheet of
  about 10 to 20 MB to the collaboration server.
- `npm run serve` keeps all three builds up for manual checks.

Scenarios are plain objects in `scenarios/*.ts`. `singleLegTests` (in
`*.single.spec.ts`) runs their prop-off and store-on legs, and `twoWindowTests`
(in `*.collab.spec.ts`) runs their two-window split. A leg that cannot prove
its build or mode is reported as BLOCKED with the reason.

Areas: `edit`, `structure`, `history`, `tabs`, `formatting`, `rules`, `files`
(single and two-window legs), `concurrency` and `mixed` (two windows only).
To run one area:

    npx playwright test --project=single scenarios/rules.single.spec.ts
    npx playwright test --project=collab --workers=1 scenarios/rules.collab.spec.ts

`npx playwright test --project=probe probes/ui.probe.spec.ts` checks every UI
helper against main, branch and branch with the store on; run it first after a
UI change in the package.

`main` is built from the merge-base with one demo-only change: the demo
connects to the collaboration server when it opens, so a main window can join a
room. The builds table in SUMMARY names it.

Results, traces and builds stay on your machine (git-ignored). Builds contain the
values from demo/.env. Share only SUMMARY.md and cell diffs.

## Running it with an agent

Everything above applies. An agent also needs the following.

### Before the first run

- Run `git fetch origin`: the main build is the merge-base with `origin/main`.
- `demo/.env` must exist. The two-window legs use `VITE_COLLAB_WS_URL`,
  `VITE_OWNER_ED_SECRET`, `VITE_COLLAB_CONTRACT_ADDRESS` and
  `VITE_COLLAB_OWNER_ADDRESS`; the demo also reads `VITE_ENS_RPC_URL`. Point
  `VITE_COLLAB_WS_URL` at a collaboration server where test rooms are allowed
  (runs so far used staging). Without these, every two-window leg is BLOCKED.
- Never print, copy or commit `demo/.env`. The builds link to it; the suite only
  needs it to exist.
- Ports 5101 (main), 5102 (branch) and 5103 (known-bad) must be free.
- Runs so far used Node 23.

### How long things take

- `npm run unit`, `npm run typecheck`, and `npx eslint e2e --ext ts` from the
  repo root take seconds. Run all three after any change to the suite.
- `npm run build-targets` installs and builds three demos the first time. Later
  runs reuse a build until its commit or `demo/.env` changes.
- `npm test` takes about 25 minutes.
- `npm run test:collab` runs one pair of windows at a time: up to about half an hour
  per area, a few hours for all of them. Run one area unless a full run is
  wanted.

Start the long commands in the background and wait for them to exit. A short
command timeout stops the run partway.

### The collaboration server is shared

- Each two-window leg opens about two small rooms on the server in `demo/.env`
  and leaves them there. A full two-window run opens about 130. Do not rerun in
  a loop.
- `npm run probe` includes the size probe, which sends 10 to 20 MB to that
  server. Ask before running it. The UI probe alone is
  `npx playwright test --project=probe probes/ui.probe.spec.ts`.

### Reading a run

- Read `SUMMARY.md` first. If the known-bad row does not read ORACLE OK, stop:
  the comparison itself is broken, and no other verdict in that run counts.
- Then compare it with `EXPECTED.md`, which lists every leg that does not pass
  on this branch today and why. Only differences from that list are news.
- BLOCKED means the leg could not prove its build, its mode or, for an offline
  row, that a window went offline. The reason says which. It is almost always
  setup: a stale build, a missing `demo/.env`, or the server out of reach.
- FLAKY means it failed, then passed on the retry. Fast typing still drops a
  character now and then; rerun that scenario once before treating it as
  anything else.

### When a leg does not pass

If the leg is listed in `EXPECTED.md` with the same symptom, there is nothing to
do. Otherwise go down this list and stop at the first one that fits.

1. **Test fault.** The steps did not do what the scenario says: a wrong cell, a
   menu that did not open, lost typing. Fix the step or the helper in `ui/` and
   keep the scenario's meaning.
2. **Representation.** Both sides show the same thing but are read differently,
   such as a default style entry one side keeps. Fix the normaliser in `read/`
   and add a unit test for it.
3. **Intended.** The store's design calls for a different result, such as a
   reference to a deleted tab showing `#REF!` until undo. Add an `intended`
   entry to the scenario with the leg, cell, field and both values.
4. **Known.** A documented known issue (see `docs/ysheetstore-progress.md`) with
   exactly this symptom. Add a `known` entry with its ID.
5. **Finding.** Anything else. Leave the verdict as it is, report the scenario,
   the leg and its lines in `SUMMARY.md`, and once it is confirmed add a row to
   `EXPECTED.md`.

Never add an intended or known entry, loosen a check, or widen a normaliser only
to turn a run green. A FAIL that is a real finding is the suite doing its job.
