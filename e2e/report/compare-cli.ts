import fs from 'node:fs';
import path from 'node:path';
import { compareRuns } from './compare';

const load = (dir: string) =>
  fs
    .readdirSync(path.join(dir, 'verdicts'))
    .map((f) =>
      JSON.parse(fs.readFileSync(path.join(dir, 'verdicts', f), 'utf8')),
    );
const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('Usage: npm run compare -- <run-a> <run-b>');
  process.exit(1);
}
const [a, b] = args.map((d) => path.resolve(__dirname, '..', 'results', d));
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
