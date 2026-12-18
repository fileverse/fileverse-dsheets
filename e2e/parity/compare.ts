import { diffSnapshots, type CellField, type DiffEntry } from '../read/diff';
import type { Snapshot } from '../read/types';
import { normalizeForParity } from './normalize';
import type { RegistryRow, RowClass } from './registry';

export type CaseVerdict =
  | 'SAME'
  | 'BUG'
  | 'INTENDED'
  | 'GOOGLE-ONLY'
  | 'NEW'
  | 'BLOCKED';

export type ClassifiedDiff = DiffEntry & {
  class: RowClass | 'new';
  ref: string | null;
};

export const PARITY_FIELDS: readonly CellField[] = [
  'text',
  'formula',
  'value',
  'align',
  'numberFormat',
];

const SEVERITY: Record<RowClass, number> = {
  bug: 3,
  intended: 2,
  'google-only': 1,
};
const VERDICT: Record<RowClass, CaseVerdict> = {
  bug: 'BUG',
  intended: 'INTENDED',
  'google-only': 'GOOGLE-ONLY',
};

const matches = (r: RegistryRow, d: DiffEntry) =>
  r.tab === d.tab &&
  r.cell === (d.cell ?? '') &&
  r.field === d.field &&
  r.dsheet === (d.left ?? null) &&
  r.google === (d.right ?? null);

// Two numbers that differ only by floating-point noise.
const within = (d: DiffEntry, tolerance?: number) =>
  tolerance !== undefined &&
  d.field === 'value' &&
  typeof d.left === 'number' &&
  typeof d.right === 'number' &&
  Math.abs(d.left - d.right) <=
    tolerance * Math.max(Math.abs(d.left), Math.abs(d.right), 1);

// Left is dSheet, right is Google. Only cell differences and a tab-name
// difference count: dSheet fills layout fields (formatRanges, borders...) that
// Google never reports, so comparing them would flag every formatted cell.
export function compareCase(
  id: string,
  dsheet: Snapshot,
  google: Snapshot,
  rows: RegistryRow[],
  extra: DiffEntry[] = [], // differences no snapshot holds, e.g. editor text
  tolerance?: number, // relative, for floating-point cases only
): {
  verdict: CaseVerdict;
  diffs: ClassifiedDiff[];
  stale: RegistryRow[];
  ambiguous: DiffEntry[];
} {
  const cellDiffs = diffSnapshots(
    normalizeForParity(dsheet),
    normalizeForParity(google),
    { cellFields: PARITY_FIELDS },
  )
    .filter((d) => d.cell !== null || d.field === 'tabs')
    .filter((d) => !within(d, tolerance));
  const entries = [...cellDiffs, ...extra];
  const mine = rows.filter((r) => r.case === id);
  const used = new Set<RegistryRow>();
  const ambiguous: DiffEntry[] = [];
  const diffs = entries.map((d): ClassifiedDiff => {
    const hits = mine.filter((r) => matches(r, d));
    for (const h of hits) used.add(h);
    if (hits.length === 1)
      return { ...d, class: hits[0].class, ref: hits[0].ref };
    if (hits.length > 1) ambiguous.push(d);
    return { ...d, class: 'new', ref: null };
  });
  const stale = mine.filter((r) => !used.has(r));
  let verdict: CaseVerdict;
  if (diffs.length === 0) verdict = 'SAME';
  else if (diffs.some((d) => d.class === 'new')) verdict = 'NEW';
  else {
    const worst = diffs
      .map((d) => d.class as RowClass)
      .reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a));
    verdict = VERDICT[worst];
  }
  return { verdict, diffs, stale, ambiguous };
}
