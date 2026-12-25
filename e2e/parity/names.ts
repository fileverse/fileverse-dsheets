import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const pad = (n: number) => String(n).padStart(3, '0');

export const utcDate = (d: Date): string => d.toISOString().slice(0, 10);

export const sheetName = (run: number, sheet: number, date: Date): string =>
  `${pad(run)} - ${pad(sheet)} - ${utcDate(date)}`;

function readRun(file: string): number {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw e;
  }
  let run: unknown;
  try {
    run = (JSON.parse(text) as { run?: unknown }).run;
  } catch {
    run = undefined;
  }
  if (typeof run !== 'number' || !Number.isInteger(run) || run < 0)
    throw new Error(
      `Run counter file is corrupt: ${file}. Expected {"run": <whole number>}.`,
    );
  return run;
}

export function nextRun(file: string): number {
  const run = readRun(file) + 1;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ run }));
  return run;
}
