import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderBugs } from './bugs';
import { CASES } from './cases';
import { parityDir, readResults, RUN_COUNTER } from './files';
import { utcDate } from './names';

// npm run parity:bugs [-- --grep "<pattern>"]: runs the parity cases (all of
// them without a grep), then writes the new differences as bug records to
// docs/parity/bugs/run-<n>.md. The oracle cases are added to any grep.
const args = process.argv.slice(2);
const g = args.indexOf('--grep');
if (g >= 0 && args[g + 1] !== undefined && !/ORC/.test(args[g + 1]))
  args[g + 1] = `ORC-0|${args[g + 1]}`;

spawnSync('npx', ['tsx', 'parity/run-cli.ts', ...args], {
  cwd: path.resolve(__dirname, '..'),
  stdio: 'inherit',
});

const run = (JSON.parse(readFileSync(RUN_COUNTER, 'utf8')) as { run: number })
  .run;
const md = renderBugs({
  run,
  date: utcDate(new Date()),
  results: readResults(parityDir(run)),
  cases: CASES,
});
const dir = path.resolve(__dirname, '..', '..', 'docs', 'parity', 'bugs');
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `run-${String(run).padStart(3, '0')}.md`);
writeFileSync(file, md);
console.log(`\nBugs written: ${file}`);
// The run exits non-zero while differences are unclassified; that is normal.
process.exit(0);
