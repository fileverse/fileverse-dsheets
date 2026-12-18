import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { parityDir, RUN_COUNTER, writeSummary } from './files';
import { nextRun, utcDate } from './names';

// One run: a number, the Playwright project, then the summary, pass or fail.
const run = nextRun(RUN_COUNTER);
const res = spawnSync(
  'npx',
  ['playwright', 'test', '--project=parity', ...process.argv.slice(2)],
  {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    env: {
      ...process.env,
      E2E_PARITY_RUN: String(run),
      E2E_PARITY_DATE: utcDate(new Date()),
    },
  },
);
const file = writeSummary(parityDir(run));
console.log(`\nParity run ${run}: ${file}`);
process.exit(res.status ?? 1);
