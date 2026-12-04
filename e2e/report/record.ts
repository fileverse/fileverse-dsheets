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
  attempt?: number;
  declared?: LegName[];
};

export const legKey = (r: LegRecord) => `${r.scenario} ${r.leg} ${r.right}`;

export function latestAttempts(records: LegRecord[]) {
  const by = new Map<string, LegRecord[]>();
  for (const r of records) by.set(legKey(r), [...(by.get(legKey(r)) ?? []), r]);
  return [...by.values()].map((list) => {
    const sorted = [...list].sort(
      (a, b) => (a.attempt ?? 0) - (b.attempt ?? 0),
    );
    return { latest: sorted[sorted.length - 1], earlier: sorted.slice(0, -1) };
  });
}

export function recordLeg(record: LegRecord) {
  const dir = path.join(process.env.E2E_RUN_DIR!, 'verdicts');
  fs.mkdirSync(dir, { recursive: true });
  const safe = {
    ...record,
    left: { ...record.left, url: redactUrl(record.left.url) },
    rightSide: { ...record.rightSide, url: redactUrl(record.rightSide.url) },
  };
  fs.writeFileSync(
    path.join(
      dir,
      `${record.scenario}.${record.leg}.${record.right}${record.attempt ? `.retry${record.attempt}` : ''}.json`,
    ),
    JSON.stringify(safe, null, 2),
  );
}
