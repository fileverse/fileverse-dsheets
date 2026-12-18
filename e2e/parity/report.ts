import { redact } from '../gsheets/auth';
import type { CaseVerdict, ClassifiedDiff } from './compare';
import type { DiffEntry } from '../read/diff';
import type { RegistryRow } from './registry';
import { ORACLE_IDS, oracleProblems } from './cases/oracle';

export type CaseResult = {
  id: string;
  sheet: string; // the shared sheet name, e.g. 007 - 012 - 2026-12-15
  verdict: CaseVerdict;
  diffs: ClassifiedDiff[];
  stale: RegistryRow[];
  ambiguous: DiffEntry[];
  reason?: string; // why a case is BLOCKED
  calibration?: string[]; // empty: Google UI and API typing read identical
  googleUrl?: string; // for LINKS.md only; never in the summary
};

export type RunMeta = {
  run: number;
  date: string;
  locale: string;
  timeZone: string;
};

const ORDER: CaseVerdict[] = [
  'SAME',
  'BUG',
  'INTENDED',
  'GOOGLE-ONLY',
  'NEW',
  'BLOCKED',
];

const show = (v: unknown) => JSON.stringify(v ?? null);
const where = (d: { tab: string; cell: string | null; field: string }) =>
  d.cell ? `${d.cell} ${d.field}` : `${d.tab} ${d.field}`;

function section(r: CaseResult): string {
  const lines = [`## ${r.id} ${r.verdict} (${r.sheet})`, ''];
  if (r.reason) lines.push(`Reason: ${r.reason}`, '');
  for (const d of r.diffs)
    lines.push(
      `- ${where(d)}: dSheet ${show(d.left)} vs Google ${show(d.right)}, ` +
        (d.class === 'new' ? 'NEW' : `${d.class} (${d.ref})`),
    );
  if (r.ambiguous.length)
    lines.push(
      '',
      'Ambiguous, more than one registry row matches (fix PARITY.md):',
      ...r.ambiguous.map((d) => `- ${where(d)}`),
    );
  if (r.stale.length)
    lines.push(
      '',
      'Stale registry rows, they match no difference now:',
      ...r.stale.map(
        (s) =>
          `- ${s.cell || s.tab} ${s.field}: dSheet ${show(s.dsheet)} vs Google ${show(s.google)} (${s.class}, ${s.ref})`,
      ),
    );
  return lines.join('\n');
}

export function renderSummary(rows: CaseResult[], meta?: RunMeta): string {
  const count = (v: CaseVerdict) => rows.filter((r) => r.verdict === v).length;
  const out: string[] = ['# Parity summary', ''];
  if (meta)
    out.push(
      `Run ${String(meta.run).padStart(3, '0')}, ${meta.date}. Google locale ${meta.locale}, time zone ${meta.timeZone}.`,
      '',
    );
  const broken = oracleProblems(rows);
  if (broken.length)
    out.push(
      'ORACLE BROKEN: no other verdict in this run counts.',
      ...broken.map((b) => `- ${b}`),
      '',
    );
  else if (!rows.some((r) => ORACLE_IDS.includes(r.id)))
    out.push('Oracle cases not run: the comparator is unproven here.', '');
  for (const r of rows)
    if (r.calibration)
      out.push(
        r.calibration.length === 0
          ? `Calibration (${r.id}): Google UI and API typing read identical.`
          : `Calibration (${r.id}) FAILED, Google UI and API typing differ:`,
        ...r.calibration.map((c) => `- ${c}`),
        '',
      );
  out.push('| Verdict | Cases |', '|--|--|');
  for (const v of ORDER) out.push(`| ${v} | ${count(v)} |`);
  const open = count('NEW');
  out.push(
    '',
    broken.length
      ? 'Not done: the oracle is broken.'
      : open === 0
        ? `Done: no NEW differences in ${rows.length} cases.`
        : `Not done: ${open} case${open === 1 ? '' : 's'} NEW, add each to PARITY.md or fix the test.`,
    '',
    '| Case | Sheet | Verdict |',
    '|--|--|--|',
    ...rows.map((r) => `| ${r.id} | ${r.sheet} | ${r.verdict} |`),
  );
  for (const r of rows.filter((x) => x.verdict !== 'SAME'))
    out.push('', section(r));
  // Belt and braces: no link or id-like string leaves this file.
  return redact(out.join('\n').replace(/https?:\/\/\S+/g, '[link]')) + '\n';
}
