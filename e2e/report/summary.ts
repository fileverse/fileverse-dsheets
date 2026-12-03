import { redact, type LegRecord } from './record';
import type { Outcome } from './outcomes';

const key = (r: LegRecord) => `${r.scenario} ${r.leg} ${r.right}`;
const isOracle = (r: LegRecord) => r.right === 'known-bad';
const evidence = (r: LegRecord) =>
  (r.blocked
    ? [r.blocked]
    : [...r.unmet, ...r.diffs, ...r.knownHits.map((k) => `known ${k}`)]
  ).join('<br>');

function shown(r: LegRecord, flaky: Set<string>) {
  if (isOracle(r))
    return r.verdict === 'REGRESSION'
      ? 'ORACLE OK'
      : r.verdict === 'BLOCKED'
        ? 'BLOCKED'
        : 'ORACLE BROKEN';
  return r.test && flaky.has(r.test) ? 'FLAKY' : r.verdict;
}

export function summarize(records: LegRecord[], outcomes: Outcome[]): string {
  const flaky = new Set(
    outcomes.filter((o) => o.result === 'FLAKY').map((o) => o.title),
  );
  const all = [...records].sort((a, b) => key(a).localeCompare(key(b)));
  const oracle = all.filter(isOracle);
  const broken = oracle.some(
    (r) => r.verdict !== 'REGRESSION' && r.verdict !== 'BLOCKED',
  );
  const proven =
    oracle.length > 0 && oracle.every((r) => r.verdict === 'REGRESSION');
  const rows = broken ? oracle : all;
  const withVerdict = new Set(records.map((r) => r.test));
  const others = broken
    ? []
    : outcomes.filter((o) => !withVerdict.has(o.title));
  const proofs = new Map<string, string>();
  for (const r of rows)
    for (const s of [r.left, r.rightSide])
      proofs.set(
        `${s.target} ${s.store ? 'store' : 'v1'}`,
        `${s.sha}${s.dirty ? ' (dirty)' : ''}, format ${s.format}${s.patches?.length ? `, demo patched: ${s.patches.join(', ')}` : ''}`,
      );
  const banner = broken
    ? [
        '> **Oracle broken:** the known-bad commit did not regress, so no other verdict in this run means anything.',
        '',
      ]
    : proven
      ? []
      : [
          '> The known-bad check did not pass in this run (not run or blocked), so its verdicts are unproven.',
          '',
        ];
  const judged = rows.filter((r) => !isOracle(r));
  const scenarios = [...new Set(judged.map((r) => r.scenario))].sort();
  const legOf = (scenario: string, leg: string) => {
    const r = judged.find((x) => x.scenario === scenario && x.leg === leg);
    return r ? shown(r, flaky) : 'NOT RUN';
  };
  const tally = (verdict: string) =>
    judged.filter((r) => shown(r, flaky) === verdict).length;
  const coverage = `Coverage: ${scenarios.length} scenario${scenarios.length === 1 ? '' : 's'}, ${judged.length} legs judged (${[
    'PASS',
    'EXPECTED',
    'KNOWN',
    'REGRESSION',
    'FAIL',
    'FLAKY',
    'BLOCKED',
  ]
    .map((v) => `${tally(v)} ${v}`)
    .join(', ')}), ${others.length} tests without a leg verdict.`;
  return [
    '# End-to-end run',
    '',
    ...banner,
    '## Builds and modes',
    '',
    '| Side | Commit and format |',
    '| -- | -- |',
    ...[...proofs].map(([side, proof]) => `| ${side} | ${proof} |`),
    '',
    '## Scenarios',
    '',
    coverage,
    '',
    '| Scenario | prop-off | store-on | two-windows |',
    '| -- | -- | -- | -- |',
    ...scenarios.map(
      (s) =>
        `| ${s} | ${legOf(s, 'prop-off')} | ${legOf(s, 'store-on')} | ${legOf(s, 'two-windows')} |`,
    ),
    '',
    '## Results',
    '',
    '| Scenario | Leg | Right side | Verdict | Evidence |',
    '| -- | -- | -- | -- | -- |',
    ...rows.map(
      (r) =>
        `| ${r.scenario} | ${r.leg} | ${r.right} | ${shown(r, flaky)} | ${evidence(r)} |`,
    ),
    '',
    ...(others.length
      ? [
          '## Tests without a leg verdict',
          '',
          '| Test | Result | Reason |',
          '| -- | -- | -- |',
          ...others.map(
            (o) => `| ${o.title} | ${o.result} | ${redact(o.reason)} |`,
          ),
          '',
        ]
      : []),
  ].join('\n');
}
