import type { LegRecord } from './record';

const key = (r: LegRecord) => `${r.scenario} ${r.leg}`;
const evidence = (r: LegRecord) =>
  (r.blocked
    ? [r.blocked]
    : [...r.unmet, ...r.diffs, ...r.knownHits.map((k) => `known ${k}`)]
  ).join('<br>') || '';

export function summarize(records: LegRecord[], flaky: Set<string>): string {
  const rows = [...records].sort((a, b) => key(a).localeCompare(key(b)));
  const proofs = new Map<string, string>();
  for (const r of rows)
    for (const s of [r.left, r.rightSide])
      proofs.set(
        `${s.target} ${s.store ? 'store' : 'v1'}`,
        `${s.sha}${s.dirty ? ' (dirty)' : ''}, format ${s.format}`,
      );
  return [
    '# End-to-end run',
    '',
    '## Builds and modes',
    '',
    '| Side | Commit and format |',
    '| -- | -- |',
    ...[...proofs].map(([side, proof]) => `| ${side} | ${proof} |`),
    '',
    '## Results',
    '',
    '| Scenario | Leg | Right side | Verdict | Evidence |',
    '| -- | -- | -- | -- | -- |',
    ...rows.map(
      (r) =>
        `| ${r.scenario} | ${r.leg} | ${r.right} | ${flaky.has(key(r)) ? 'FLAKY' : r.verdict} | ${evidence(r)} |`,
    ),
    '',
  ].join('\n');
}
