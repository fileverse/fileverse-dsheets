import path from 'node:path';
import type { Verdict } from './verdict';

export const keepEvidence = (verdict: Verdict) =>
  !['PASS', 'EXPECTED', 'KNOWN'].includes(verdict);

export const evidencePaths = (runDir: string, tag: string) => ({
  shot: path.join(runDir, 'evidence', `${tag}.png`),
  trace: path.join(runDir, 'evidence', `${tag}.zip`),
});
