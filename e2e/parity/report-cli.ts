import { readFileSync } from 'node:fs';
import { parityDir, RUN_COUNTER, writeSummary } from './files';

// npm run parity:report [-- <run>]: rebuild the summary, the last run by default.
const run =
  Number(process.argv[2]) ||
  (JSON.parse(readFileSync(RUN_COUNTER, 'utf8')) as { run: number }).run;
console.log(writeSummary(parityDir(run)));
