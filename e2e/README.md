# dSheet end-to-end suite

Runs the demo app in a real browser and compares builds and modes.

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
