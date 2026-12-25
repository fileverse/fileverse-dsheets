import { parityCase, type ParityCase, type ParityStep } from '../model';
import { TICKET, down } from './base-grid';
import { POOLS } from './pools';
import { DATA_TYPES, type DataType } from './pools';

// Find and replace (docs/parity/test-cases.md section 1). Every search is a
// replace all in a specific range, because a plain find leaves nothing a
// snapshot can read: the cells it matches are the cells that change. What is
// searched for is the text a cell shows, read by each side from its own sheet
// (`shown`), so a type whose shown text differs from what was typed is still
// searched for what the user sees. Source columns are never replaced in.
// dSheet has no "search shown values" switch, disables Replace all when
// "Replace with" is empty, and its replace-one-by-one leaves no result a
// snapshot can read, so those are not tested.

const TYPES = DATA_TYPES.filter(
  (t): t is Exclude<DataType, 'empty'> => t !== 'empty',
);

// The pool typed down a column in one step, then the slots that are typed and
// cleared (a value typed then deleted) cleared.
const typeColumn = (t: DataType, c: string): ParityStep[] => [
  { do: 'type-column', at: `${c}1`, texts: POOLS[t].map((p) => p.typed) },
  ...POOLS[t].flatMap((p, i): ParityStep[] =>
    p.thenClear ? [{ do: 'clear', at: down(c)(i) }] : [],
  ),
];

type FindReplace = Extract<ParityStep, { do: 'find-replace' }>;

// A replace all in `range`.
const run = (
  range: string,
  find: FindReplace['find'],
  replace: FindReplace['replace'],
  opts: Pick<FindReplace, 'matchCase' | 'entireCell' | 'formulas'> = {},
): FindReplace => ({ do: 'find-replace', find, replace, in: range, ...opts });

const column = (c: string) => `${c}1:${c}12`;

function findColumn(t: DataType): ParityCase {
  const first = { shown: 'K1' };
  return parityCase({
    id: `find-replace.${t}.find-column`,
    title: `${t} samples: replace all of the shown text of K1 with X in column A; C with match entire cell; E with match case; G with the first half of it; I within formulas too`,
    ticket: TICKET,
    steps: [
      ...['A', 'C', 'E', 'G', 'I', 'K'].flatMap((c) => typeColumn(t, c)),
      run(column('A'), first, 'X'),
      run(column('C'), first, 'X', { entireCell: true }),
      run(column('E'), first, 'X', { matchCase: true }),
      run(column('G'), { ...first, part: 'half' }, 'X'),
      run(column('I'), first, 'X', { formulas: true }),
    ],
    read: ['A1:K12'],
  });
}

function replaceRange(t: DataType): ParityCase {
  const from = { shown: 'S1' };
  const to = { shown: 'S2' };
  const other = { shown: 'S3' };
  return parityCase({
    id: `find-replace.${t}.replace-range`,
    title: `${t} samples in two columns: replace the shown text of S1 with that of S2 in A1:B12; with that of S3 in D1:E12; in column H only of G:H; then in J1:K12 and undone; then in M1:N12, undone and redone`,
    ticket: TICKET,
    steps: [
      ...['A', 'B', 'D', 'E', 'G', 'H', 'J', 'K', 'M', 'N', 'S'].flatMap((c) =>
        typeColumn(t, c),
      ),
      run('A1:B12', from, to),
      run('D1:E12', from, other),
      run(column('H'), from, to),
      run('J1:K12', from, to),
      { do: 'undo' },
      run('M1:N12', from, to),
      { do: 'undo' },
      { do: 'redo' },
    ],
    read: ['A1:N12', 'S1:S12'],
  });
}

export const FIND_REPLACE_CASES: ParityCase[] = TYPES.flatMap((t) => [
  findColumn(t),
  replaceRange(t),
]);
