import fs from 'node:fs';
import path from 'node:path';
import { summarize } from './summary';
import { outcomesOf } from './outcomes';
import type { LegRecord } from './record';

const results = path.resolve(__dirname, '..', 'results');
const reports = (dir: string) =>
  fs.readdirSync(dir).filter((f) => /^playwright-\d+\.json$/.test(f));
const verdicts = (dir: string) =>
  fs.existsSync(path.join(dir, 'verdicts'))
    ? fs.readdirSync(path.join(dir, 'verdicts'))
    : [];
const runDir =
  process.argv[2] ??
  fs
    .readdirSync(results)
    .filter((d) => !d.startsWith('.'))
    .filter((d) => {
      const full = path.join(results, d);
      return reports(full).length > 0 || verdicts(full).length > 0;
    })
    .sort()
    .pop();
if (!runDir) throw new Error('No run in results/');
const dir = path.isAbsolute(runDir) ? runDir : path.join(results, runDir);
const records: LegRecord[] = verdicts(dir).map((f) =>
  JSON.parse(fs.readFileSync(path.join(dir, 'verdicts', f), 'utf8')),
);
const outcomes = reports(dir).flatMap((f) =>
  outcomesOf(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))),
);
fs.writeFileSync(path.join(dir, 'SUMMARY.md'), summarize(records, outcomes));
console.log(path.join(dir, 'SUMMARY.md'));
