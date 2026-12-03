import fs from 'node:fs';
import path from 'node:path';
import { summarize } from './summary';
import type { LegRecord } from './record';

const results = path.resolve(__dirname, '..', 'results');
const hasVerdicts = (d: string) =>
  fs.readdirSync(path.join(results, d, 'verdicts'), { withFileTypes: true })
    .length > 0;
const runDir =
  process.argv[2] ??
  fs
    .readdirSync(results)
    .filter(
      (d) =>
        !d.startsWith('.') &&
        fs.existsSync(path.join(results, d, 'verdicts')) &&
        hasVerdicts(d),
    )
    .sort()
    .pop();
if (!runDir) throw new Error('No run with verdicts in results/');
const dir = path.isAbsolute(runDir) ? runDir : path.join(results, runDir);
const records: LegRecord[] = fs
  .readdirSync(path.join(dir, 'verdicts'))
  .map((f) =>
    JSON.parse(fs.readFileSync(path.join(dir, 'verdicts', f), 'utf8')),
  );
const flaky = new Set<string>();
const last = path.join(results, '.last-run.json');
if (fs.existsSync(last)) {
  type Suite = {
    title: string;
    specs?: { title: string; tests?: { status: string }[] }[];
    suites?: Suite[];
  };
  const walk = (suite: Suite): void => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests ?? [])
        if (t.status === 'flaky') flaky.add(`${suite.title} ${spec.title}`);
    for (const s of suite.suites ?? []) walk(s);
  };
  for (const s of JSON.parse(fs.readFileSync(last, 'utf8')).suites ?? [])
    walk(s);
}
fs.writeFileSync(path.join(dir, 'SUMMARY.md'), summarize(records, flaky));
console.log(path.join(dir, 'SUMMARY.md'));
