# dSheet end-to-end suite

Runs the demo app in a real browser and compares builds and modes.

    cd e2e
    npm ci
    npx playwright install chromium
    npm run build-targets      # builds main, branch and known-bad demos
    npm test                   # one-window scenarios
    npm run test:collab        # two-window scenarios (needs demo/.env)
    npm run summary            # writes results/<run>/SUMMARY.md

Results, traces and builds stay on your machine (git-ignored). Builds contain the
values from demo/.env. Share only SUMMARY.md and cell diffs.
