import type { CaseVerdict } from './compare';
import type { CaseResult } from './report';

// The parity metric of a run: how much of what the harness compared matched.
// Two numbers, both against Google Sheets as the reference:
//   case parity  SAME cases / cases that ran to the end
//   cell parity  compared cells with no difference / compared cells
// BLOCKED cases are left out of both shares (they compared nothing) and are
// reported apart. INTENDED and GOOGLE-ONLY are not parity: the products still
// differ there, a person only decided it is fine.

const VERDICTS: CaseVerdict[] = [
  'SAME',
  'BUG',
  'INTENDED',
  'GOOGLE-ONLY',
  'NEW',
  'BLOCKED',
];

const colNumber = (letters: string): number =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

// The number of cells in A1-style ranges: "A1", "A1:D12".
export function cellCount(ranges: string[]): number {
  let total = 0;
  for (const r of ranges) {
    const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r);
    if (!m) throw new Error(`Cannot count the cells of range "${r}"`);
    const [, c1, r1, c2 = c1, r2 = r1] = m;
    total +=
      (Math.abs(colNumber(c2) - colNumber(c1)) + 1) *
      (Math.abs(Number(r2) - Number(r1)) + 1);
  }
  return total;
}

// "entry.number.type-samples" belongs to the area "entry.number". Planted
// oracle cases and ids without dots belong to none.
export function areaOf(id: string): string | null {
  const parts = id.split('.');
  return parts.length >= 3 ? `${parts[0]}.${parts[1]}` : null;
}

// An area is a whole area ("entry.number") or a prefix of one ("entry").
export const matchesArea = (id: string, area: string): boolean =>
  areaOf(id) !== null && (id === area || id.startsWith(`${area}.`));

export type Metric = {
  total: number; // cases in the area
  blocked: number;
  run: number; // cases that ran to the end
  same: number;
  counts: Record<CaseVerdict, number>;
  casePct: number | null;
  cells: number; // cells compared, in the cases that ran
  cellsDiffering: number;
  cellPct: number | null;
};

const pct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((1000 * part) / whole) / 10;

const differingCells = (r: CaseResult): number =>
  new Set(
    r.diffs.flatMap((d) => (d.cell === null ? [] : [`${d.tab}!${d.cell}`])),
  ).size;

export function parityMetric(
  results: CaseResult[],
  reads: Record<string, string[]>,
  area?: string,
): Metric {
  const inArea = results.filter((r) =>
    area === undefined ? areaOf(r.id) !== null : matchesArea(r.id, area),
  );
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0])) as Record<
    CaseVerdict,
    number
  >;
  let cells = 0;
  let cellsDiffering = 0;
  for (const r of inArea) {
    counts[r.verdict]++;
    if (r.verdict === 'BLOCKED') continue;
    const read = reads[r.id];
    if (!read) throw new Error(`No read ranges known for case ${r.id}`);
    cells += cellCount(read);
    cellsDiffering += differingCells(r);
  }
  const run = inArea.length - counts.BLOCKED;
  return {
    total: inArea.length,
    blocked: counts.BLOCKED,
    run,
    same: counts.SAME,
    counts,
    casePct: pct(counts.SAME, run),
    cells,
    cellsDiffering,
    cellPct: pct(cells - cellsDiffering, cells),
  };
}

const show = (p: number | null) => (p === null ? 'n/a' : `${p}%`);

const row = (label: string, m: Metric) =>
  `| ${label} | ${m.total} | ${VERDICTS.map((v) => m.counts[v]).join(' | ')} | ${show(m.casePct)} | ${show(m.cellPct)} (${m.cells - m.cellsDiffering}/${m.cells}) |`;

export function renderMetric(input: {
  run: number;
  date: string;
  area?: string;
  results: CaseResult[];
  reads: Record<string, string[]>;
}): string {
  const { run, date, area, results, reads } = input;
  const scoped = results.filter((r) =>
    area === undefined ? areaOf(r.id) !== null : matchesArea(r.id, area),
  );
  const head = `# Parity metric, run ${String(run).padStart(3, '0')}, ${date}${area ? `, ${area}` : ''}\n`;
  if (scoped.length === 0)
    return `${head}\nNo cases${area ? ` match "${area}"` : ''} in this run.\n`;

  const areas = area
    ? [area]
    : [...new Set(scoped.map((r) => areaOf(r.id) as string))].sort();
  const lines = [
    head,
    '| Area | Cases | SAME | BUG | INTENDED | GOOGLE-ONLY | NEW | BLOCKED | Case parity | Cell parity |',
    '|--|--|--|--|--|--|--|--|--|--|',
    ...areas.map((a) => row(a, parityMetric(results, reads, a))),
  ];
  if (!area) lines.push(row('**Total**', parityMetric(results, reads)));

  const notSame = scoped.filter((r) => r.verdict !== 'SAME');
  if (notSame.length > 0) {
    lines.push(
      '',
      '## Cases that are not SAME',
      '',
      '| Case | Verdict | Differing |',
      '|--|--|--|',
      ...notSame.map((r) => {
        const n = differingCells(r);
        return `| ${r.id} | ${r.verdict} | ${r.verdict === 'BLOCKED' ? (r.reason ?? 'blocked') : `${n} cell${n === 1 ? '' : 's'}`} |`;
      }),
    );
  }
  lines.push(
    '',
    '- Case parity: SAME cases / cases that ran to the end. Cell parity: compared cells with no difference / compared cells. BLOCKED cases are in neither share.',
    '- INTENDED and GOOGLE-ONLY are not parity: the products still differ.',
    '- A cell with several differing fields counts once. A difference on a whole tab (no cell) is not in the cell count.',
    '',
  );
  return lines.join('\n');
}
