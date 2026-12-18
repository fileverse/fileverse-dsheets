import { parityCase, type ParityCase, type ParityStep } from '../model';
import { FORMATS, TICKET, down, fmt, typePool } from './base-grid';
import { DATA_TYPES, POOLS, type DataType } from './pools';

// Sort (docs/parity/test-cases.md section 1). dSheet sorts a range by the
// column the selection starts in, in one direction, with no header-row option
// and no second sort key, so only those are tested. Each variant gets its own
// column(s), because a case reads only the final state and a sort is not
// reversible by a second one.

const sort = (at: string, dir: 'asc' | 'desc'): ParityStep => ({
  do: 'sort',
  at,
  dir,
});

const label = (r: number): ParityStep => ({
  do: 'type',
  at: '',
  text: `r${r}`,
});

// r1..rN beside the pool, typed through the API on Google (plain text).
const labels = (c: string, n: number): ParityStep[] =>
  Array.from({ length: n }, (_, i) => ({
    ...label(i + 1),
    at: `${c}${i + 1}`,
  }));

// The pool, repeated and cut to exactly 1,000 lines, for one paste.
function thousandRows(t: DataType): string {
  const lines = POOLS[t].map((p) => p.typed ?? '');
  return Array.from({ length: 1000 }, (_, i) => lines[i % lines.length]).join(
    '\n',
  );
}

function columnAsc(t: DataType): ParityCase {
  const [own] = FORMATS[t];
  return parityCase({
    id: `sort.${t}.column-asc`,
    title: `${t} samples, one column: A ascending, C descending, E2:E12 ascending (row 1 left out), G ascending then undone then descending, I a 1,000-row paste ascending`,
    ticket: TICKET,
    steps: [
      ...['A', 'C', 'E', 'G'].flatMap((c) => typePool(t, down(c), true)),
      ...['A', 'C', 'E', 'G'].map((c) => fmt(`${c}1:${c}12`, own)),
      sort('A1:A12', 'asc'),
      sort('C1:C12', 'desc'),
      sort('E2:E12', 'asc'),
      sort('G1:G12', 'asc'),
      { do: 'undo' },
      sort('G1:G12', 'desc'),
      { do: 'paste-text', at: 'I1', text: thousandRows(t) },
      sort('I1:I1000', 'asc'),
    ],
    read: ['A1:A12', 'C1:C12', 'E1:E12', 'G1:G12', 'I1:I1000'],
  });
}

function rangeDesc(t: DataType): ParityCase {
  const [own] = FORMATS[t];
  return parityCase({
    id: `sort.${t}.range-desc`,
    title: `${t} samples with row labels r1..r12: A1:B12 descending then ascending by A; D1:E15 descending with 3 repeats of D1; G1:G12 descending alone, so the labels stay; formats follow their rows`,
    ticket: TICKET,
    steps: [
      // block 1: A:B, sorted down and then back up
      ...typePool(t, down('A'), true),
      ...labels('B', 12),
      fmt('A1:A12', own),
      sort('A1:B12', 'desc'),
      sort('A1:B12', 'asc'),
      // block 2: D:E with the first value repeated in rows 13 to 15
      ...typePool(t, down('D'), true),
      ...labels('E', 15),
      ...[13, 14, 15].flatMap((r): ParityStep[] =>
        POOLS[t][0].typed === null
          ? []
          : [
              {
                do: 'type',
                at: `D${r}`,
                text: POOLS[t][0].typed!,
                drive: 'ui',
              },
            ],
      ),
      fmt('D1:D15', own),
      sort('D1:E15', 'desc'),
      // block 3: the value column sorted without its labels
      ...typePool(t, down('G'), true),
      ...labels('H', 12),
      sort('G1:G12', 'desc'),
    ],
    read: ['A1:B12', 'D1:E15', 'G1:H12'],
  });
}

export const SORT_CASES: ParityCase[] = DATA_TYPES.flatMap((t) => [
  columnAsc(t),
  rangeDesc(t),
]);
