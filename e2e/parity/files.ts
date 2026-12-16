import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { GSHEETS_DIR } from '../gsheets/session';
import { renderSummary, type CaseResult, type RunMeta } from './report';

export const RUN_COUNTER = path.join(GSHEETS_DIR, 'run-counter.json');

export const parityDir = (run: number): string =>
  path.resolve(
    __dirname,
    '..',
    'results',
    String(run).padStart(3, '0'),
    'parity',
  );

export const linksFile = (dir: string) => path.join(dir, 'LINKS.md');
const casesDir = (dir: string) => path.join(dir, 'cases');
const metaFile = (dir: string) => path.join(dir, 'meta.json');

// URLs hold sheet ids: this file stays in the git-ignored results folder.
export function addLink(dir: string, id: string, sheet: string, gid: string) {
  mkdirSync(dir, { recursive: true });
  const file = linksFile(dir);
  if (!existsSync(file))
    writeFileSync(file, '| Sheet | Case | Google |\n|--|--|--|\n');
  appendFileSync(
    file,
    `| ${sheet} | ${id} | https://docs.google.com/spreadsheets/d/${gid}/edit |\n`,
  );
}

export const parseLinks = (markdown: string): { name: string; id: string }[] =>
  markdown.split('\n').flatMap((line) => {
    const m = /^\| ([^|]+) \|.*\/spreadsheets\/d\/([\w-]+)\//.exec(line);
    return m ? [{ name: m[1].trim(), id: m[2] }] : [];
  });

export function saveResult(dir: string, result: CaseResult) {
  mkdirSync(casesDir(dir), { recursive: true });
  writeFileSync(
    path.join(casesDir(dir), `${result.id}.json`),
    JSON.stringify(result, null, 2),
  );
}

export function readResults(dir: string): CaseResult[] {
  if (!existsSync(casesDir(dir))) return [];
  return readdirSync(casesDir(dir))
    .map(
      (f) =>
        JSON.parse(
          readFileSync(path.join(casesDir(dir), f), 'utf8'),
        ) as CaseResult,
    )
    .sort((a, b) => a.sheet.localeCompare(b.sheet));
}

export function saveMeta(dir: string, meta: RunMeta) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(metaFile(dir), JSON.stringify(meta));
}

export function writeSummary(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const meta = existsSync(metaFile(dir))
    ? (JSON.parse(readFileSync(metaFile(dir), 'utf8')) as RunMeta)
    : undefined;
  const file = path.join(dir, 'PARITY-SUMMARY.md');
  writeFileSync(file, renderSummary(readResults(dir), meta));
  return file;
}
