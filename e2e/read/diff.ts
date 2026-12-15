import { stable } from './stable';
import type { Snapshot, TabSnap } from './types';

export type DiffEntry = {
  tab: string;
  cell: string | null;
  field: string;
  left: unknown;
  right: unknown;
};

const refKey = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  const col = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  return [Number(m[2]), col] as const;
};

const byRef = (a: string, b: string) => {
  const [ra, ca] = refKey(a);
  const [rb, cb] = refKey(b);
  return ra - rb || ca - cb;
};

const LAYOUT: (keyof TabSnap)[] = [
  'hidden',
  'merges',
  'hiddenRows',
  'hiddenCols',
  'rowHeights',
  'colWidths',
  'frozen',
  'borders',
  'formatRanges',
  'rules',
  'validations',
  'filter',
  'hyperlinks',
];

export type CellField =
  | 'text'
  | 'formula'
  | 'value'
  | 'style'
  | 'align'
  | 'numberFormat';

const DEFAULT_FIELDS: readonly CellField[] = [
  'text',
  'formula',
  'value',
  'style',
];

export function diffSnapshots(
  a: Snapshot,
  b: Snapshot,
  opts: { cellFields?: readonly CellField[] } = {},
): DiffEntry[] {
  const fields = opts.cellFields ?? DEFAULT_FIELDS;
  const out: DiffEntry[] = [];
  const left = a.tabs.map((t) => t.name);
  const right = b.tabs.map((t) => t.name);
  if (stable(left) !== stable(right))
    out.push({ tab: '*', cell: null, field: 'tabs', left, right });
  for (const ta of a.tabs) {
    const tb = b.tabs.find((t) => t.name === ta.name);
    if (!tb) continue;
    const refs = [
      ...new Set([...Object.keys(ta.cells), ...Object.keys(tb.cells)]),
    ].sort(byRef);
    for (const ref of refs)
      for (const field of fields) {
        const l = ta.cells[ref]?.[field] ?? null;
        const r = tb.cells[ref]?.[field] ?? null;
        if (l !== r)
          out.push({ tab: ta.name, cell: ref, field, left: l, right: r });
      }
    for (const field of LAYOUT)
      if (stable(ta[field]) !== stable(tb[field]))
        out.push({
          tab: ta.name,
          cell: null,
          field,
          left: ta[field],
          right: tb[field],
        });
  }
  if (stable(a.names ?? []) !== stable(b.names ?? []))
    out.push({
      tab: '*',
      cell: null,
      field: 'names',
      left: a.names ?? [],
      right: b.names ?? [],
    });
  return out;
}

export const formatDiff = (d: DiffEntry) =>
  d.cell
    ? `${d.tab}!${d.cell} ${d.field}: ${JSON.stringify(d.left)} vs ${JSON.stringify(d.right)}`
    : `${d.tab} ${d.field}: ${JSON.stringify(d.left)} vs ${JSON.stringify(d.right)}`;
