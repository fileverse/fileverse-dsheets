import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CASES } from './cases';
import { parityDir, readResults, RUN_COUNTER } from './files';
import { renderMetric } from './metric';
import { utcDate } from './names';

// npm run parity:metric [-- <run>] [-- --area <area>]
// The parity metric of a run (the last by default), for all areas or one:
//   npm run parity:metric -- 20 --area entry.number
// Prints it and writes PARITY-METRIC.md next to the run's summary.
const args = process.argv.slice(2);
const a = args.indexOf('--area');
const area = a >= 0 ? args[a + 1] : undefined;
if (a >= 0 && !area) throw new Error('--area needs a value, e.g. entry.number');
const runArg = args.find((x, i) => /^\d+$/.test(x) && i !== a + 1);
const run =
  Number(runArg) ||
  (JSON.parse(readFileSync(RUN_COUNTER, 'utf8')) as { run: number }).run;

const dir = parityDir(run);
const reads = Object.fromEntries(CASES.map((c) => [c.id, c.read]));
const md = renderMetric({
  run,
  date: utcDate(new Date()),
  area,
  results: readResults(dir),
  reads,
});
writeFileSync(path.join(dir, 'PARITY-METRIC.md'), md);
console.log(md);
