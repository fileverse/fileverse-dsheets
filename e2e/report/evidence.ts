import fs from 'node:fs';
import path from 'node:path';
import type { Verdict } from './verdict';

export const keepEvidence = (verdict: Verdict) =>
  !['PASS', 'EXPECTED', 'KNOWN'].includes(verdict);

export const evidencePaths = (runDir: string, tag: string) => ({
  shot: path.join(runDir, 'evidence', `${tag}.png`),
  trace: path.join(runDir, 'evidence', `${tag}.zip`),
});

export function fileEvidence(
  verdict: Verdict,
  files: string[],
  runDir: string,
) {
  if (keepEvidence(verdict))
    return files
      .filter((f) => fs.existsSync(f))
      .map((f) => path.relative(runDir, f));
  for (const f of files) fs.rmSync(f, { force: true });
  return undefined;
}

export const attemptTag = (tag: string, attempt: number) =>
  attempt ? `${tag}.retry${attempt}` : tag;
