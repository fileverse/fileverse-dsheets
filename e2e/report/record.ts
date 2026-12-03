import fs from 'node:fs';
import path from 'node:path';
import type { LegName, Verdict } from './verdict';

export const redactUrl = (url: string) =>
  url.replace(/#.*$/, '').replace(/([?&])key=[^&]*/g, '$1key=REDACTED');

export const redact = (text: string) =>
  text.replace(/([#?&])key=[^&\s"'#]*/g, '$1key=REDACTED');

export type SideSummary = {
  target: string;
  store: boolean;
  sha: string;
  dirty: boolean;
  patches?: string[];
  format: number;
  events: Record<string, number>;
  failing: string[];
  selfCheckSeen: boolean | null;
  url: string;
};
export type LegRecord = {
  scenario: string;
  test?: string;
  leg: LegName;
  right: string;
  verdict: Verdict;
  diffs: string[];
  unmet: string[];
  knownHits: string[];
  left: SideSummary;
  rightSide: SideSummary;
  blocked?: string;
  evidence?: string[];
  note?: string;
};

export function recordLeg(record: LegRecord) {
  const dir = path.join(process.env.E2E_RUN_DIR!, 'verdicts');
  fs.mkdirSync(dir, { recursive: true });
  const safe = {
    ...record,
    left: { ...record.left, url: redactUrl(record.left.url) },
    rightSide: { ...record.rightSide, url: redactUrl(record.rightSide.url) },
  };
  fs.writeFileSync(
    path.join(dir, `${record.scenario}.${record.leg}.${record.right}.json`),
    JSON.stringify(safe, null, 2),
  );
}
