import {
  latestAttempts,
  legKey as key,
  redact,
  type LegRecord,
} from './record';
import type { Outcome } from './outcomes';

const LEG_TITLE = /^(\S+) (prop-off|store-on|two-windows)$/;
const isOracle = (r: LegRecord) => r.right === 'known-bad';
const lines = (r: LegRecord) =>
  r.blocked
    ? [r.blocked]
    : [...r.unmet, ...r.diffs, ...r.knownHits.map((k) => `known ${k}`)];
const evidence = (r: LegRecord, earlier: LegRecord[] = []) =>
  [
    ...lines(r),
    ...(r.note ? [r.note] : []),
    ...earlier
      .filter((e) => e.verdict !== r.verdict)
      .flatMap((e) => [
        `earlier attempt: ${e.verdict}`,
        ...lines(e),
        ...(e.evidence ?? []),
      ]),
  ].join('<br>');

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
  const attempts = latestAttempts(records);
  const earlierOf = new Map(attempts.map((a) => [key(a.latest), a.earlier]));
  const all = attempts
    .map((a) => a.latest)
    .sort((a, b) => key(a).localeCompare(key(b)));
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
  const stopped = others.flatMap((o) => {
    const m = LEG_TITLE.exec(o.title);
    return m ? [{ scenario: m[1], leg: m[2], result: o.result }] : [];
  });
  const scenarios = [
    ...new Set([...judged, ...stopped].map((r) => r.scenario)),
  ].sort();
  const legOf = (scenario: string, leg: string) => {
    const r = judged.find((x) => x.scenario === scenario && x.leg === leg);
    if (r) return shown(r, flaky);
    const s = stopped.find((x) => x.scenario === scenario && x.leg === leg);
    if (s) return s.result;
    const declared = judged.find(
      (x) => x.scenario === scenario && x.declared,
    )?.declared;
    return declared && !declared.includes(leg as never) ? '-' : 'NOT RUN';
  };
  const tally = (verdict: string) =>
    judged.filter((r) => shown(r, flaky) === verdict).length;
  const plural = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? '' : 's'}`;
  const coverage = `Coverage: ${plural(scenarios.length, 'scenario')}, ${judged.length} legs judged (${[
    'PASS',
    'EXPECTED',
    'KNOWN',
    'REGRESSION',
    'FAIL',
    'FLAKY',
    'BLOCKED',
  ]
    .map((v) => `${tally(v)} ${v}`)
    .join(
      ', ',
    )}), ${stopped.length ? `${plural(stopped.length, 'leg')} stopped before a verdict, ` : ''}${others.length} tests without a leg verdict.`;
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
        `| ${r.scenario} | ${r.leg} | ${r.right} | ${shown(r, flaky)} | ${evidence(r, earlierOf.get(key(r)))} |`,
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
