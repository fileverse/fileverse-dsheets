import fs from 'node:fs';
import path from 'node:path';
import { compareRuns } from './compare';

const load = (dir: string) =>
  fs
    .readdirSync(path.join(dir, 'verdicts'))
    .map((f) =>
      JSON.parse(fs.readFileSync(path.join(dir, 'verdicts', f), 'utf8')),
    );
const [a, b] = process.argv
  .slice(2)
  .map((d) => path.resolve(__dirname, '..', 'results', d));
const result = compareRuns(load(a), load(b));
console.log(
  [
    'New failures:',
    ...result.newFailures,
    '',
    'Fixed:',
    ...result.fixed,
    '',
    'All changes:',
    ...result.changed,
  ].join('\n'),
);
