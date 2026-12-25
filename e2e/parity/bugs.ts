import type { ParityCase, ParityStep } from './model';
import type { CaseResult } from './report';
import { ORACLE_IDS, oracleProblems } from './cases/oracle';

// Turns the NEW differences of a run into short bug records for an agent:
// input, both values, scope and the command that proves a fix. Cells that
// differ the same way (same field, same value shapes) are one record.

const show = (v: unknown) => JSON.stringify(v ?? null);

// A value without its digits or leading sign: "1.00E+1" and "-1.00E+0" differ the same way.
export function shape(v: unknown): string {
  if (v === null || v === undefined) return 'empty';
  if (typeof v === 'string')
    return JSON.stringify(v.replace(/\d/g, '0').replace(/^[-+]/, ''));
  return typeof v;
}

type Occurrence = {
  caseId: string;
  cell: string;
  left: unknown;
  right: unknown;
};
type Group = { field: string; left: string; right: string; hits: Occurrence[] };

// The steps that matter for one cell: its own typing and every non-typing
// step. A formula needs the cells it reads, so then all typing stays.
function relevant(steps: ParityStep[], cell: string): ParityStep[] {
  const own = steps.find((s) => s.do === 'type' && s.at === cell);
  const formula = own?.do === 'type' && own.text.startsWith('=');
  return steps.filter((s) => s.do !== 'type' || formula || s.at === cell);
}

function oneLine(steps: ParityStep[]): string {
  const out: string[] = [];
  for (const s of steps) {
    if (s.do === 'type') out.push(`type ${s.at}=${s.text}`);
    else if (s.do === 'format') out.push(`format ${s.at} ${s.kind}`);
    else if (s.do === 'fill') out.push(`fill ${s.from} to ${s.to}`);
    else if (s.do === 'copy') out.push(`copy ${s.at}`);
    else if (s.do === 'paste')
      out.push(`paste ${s.at}${s.mode ? ` ${s.mode}` : ''}`);
    else if (s.do === 'clear') out.push(`clear ${s.at}`);
    else if (s.do === 'paste-text') out.push(`paste-text ${s.at}`);
    else out.push(s.do);
  }
  return out.join('; ');
}

// What was last typed into a cell, if the case typed it.
function typedAt(c: ParityCase | undefined, cell: string): string | undefined {
  let text: string | undefined;
  for (const s of c?.steps ?? [])
    if (s.do === 'type' && s.at === cell) text = s.text;
  return text;
}

export function renderBugs(input: {
  run: number;
  date: string;
  results: CaseResult[];
  cases: ParityCase[];
}): string {
  const { run, date, results, cases } = input;
  const byId = new Map(cases.map((c) => [c.id, c]));
  const lines = [
    `# Parity bugs, run ${String(run).padStart(3, '0')}, ${date}`,
    '',
  ];

  const oracle = oracleProblems(results);
  if (oracle.length)
    lines.push(`ORACLE BROKEN: ignore this run. ${oracle.join('; ')}`, '');

  const groups = new Map<string, Group>();
  for (const r of results) {
    if (ORACLE_IDS.includes(r.id)) continue;
    for (const d of r.diffs) {
      if (d.class !== 'new') continue;
      const key = `${d.field}|${shape(d.left)}|${shape(d.right)}`;
      const g = groups.get(key) ?? {
        field: d.field,
        left: shape(d.left),
        right: shape(d.right),
        hits: [],
      };
      g.hits.push({
        caseId: r.id,
        cell: d.cell ?? d.tab,
        left: d.left,
        right: d.right,
      });
      groups.set(key, g);
    }
  }

  const sorted = [...groups.values()].sort(
    (a, b) => b.hits.length - a.hits.length,
  );
  if (!sorted.length) lines.push('No new differences.', '');
  sorted.forEach((g, i) => {
    const ex = g.hits[0];
    const ids = [...new Set(g.hits.map((h) => h.caseId))].sort();
    const typed = typedAt(byId.get(ex.caseId), ex.cell);
    const others = [...new Set(g.hits.map((h) => h.cell))]
      .filter((c) => c !== ex.cell)
      .slice(0, 5);
    lines.push(
      `## BUG ${i + 1} ${g.field}: dSheet ${show(ex.left)} vs Google ${show(ex.right)}`,
      '```',
      `repro:   ${ex.caseId}: ${oneLine(relevant(byId.get(ex.caseId)?.steps ?? [], ex.cell))}`,
      `input:   ${ex.cell}${typed === undefined ? '' : ` typed \`${typed}\``}`,
      `dSheet:  ${g.field} ${show(ex.left)}`,
      `Google:  ${g.field} ${show(ex.right)}`,
      ...(others.length
        ? [`also:    ${others.join(', ')}${others.length === 5 ? ', ...' : ''}`]
        : []),
      `scope:   ${ids.join(', ')}; ${g.hits.length} cell${g.hits.length === 1 ? '' : 's'}`,
      `verify:  npm run parity -- --grep "ORC-0|${ids.slice(0, 3).join('|')}"  (${g.field} of ${ex.cell} must read SAME)`,
      '```',
      '',
    );
  });

  const blocked = results.filter((r) => r.verdict === 'BLOCKED');
  if (blocked.length)
    lines.push(
      '## Blocked, not run to the end',
      ...blocked.map((r) => `- ${r.id}: ${r.reason ?? 'unknown'}`),
      '',
    );
  return lines.join('\n');
}
