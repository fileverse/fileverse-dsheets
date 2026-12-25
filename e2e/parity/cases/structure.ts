import { a1, colName } from '../../read/normalize';
import {
  parityCase,
  type Axis,
  type ParityCase,
  type ParityStep,
} from '../model';
import { TICKET } from './base-grid';

// Structure: insert and delete rows and columns (docs/parity/test-cases.md,
// section 1, `structure.reference.*`). An insert or delete shifts everything
// below or beside it, and a case reads only its final state, so each variant
// gets its own copy of the fixture, and the copies are operated on from the
// last to the first: an operation moves only what lies after it, so the
// positions of the copies still to do stay as laid out.
//
// A copy is the spec's fixture (a block of 1..15 by row, then SUM of the block,
// a cell reference, an absolute one, a whole column and a whole row), with the
// five formulas moved from beside the block to a row under it, so that
// deleting the block's first row leaves the formulas to read. Rows cases stack
// the copies downwards, columns cases lay them side by side.
//
// dSheet's sheet has 84 rows and 60 columns, and a selection stops there:
// "far" is row 80 (not 1000) and the largest insert is 80 rows (not 100).

const PITCH: Record<Axis, number> = { rows: 10, columns: 12 };

// The top-left cell of copy `k`: a 1-based row and a 0-based column.
export function copyOrigin(
  axis: Axis,
  k: number,
): { row: number; col: number } {
  return axis === 'rows'
    ? { row: 1 + k * PITCH.rows, col: 0 }
    : { row: 1, col: k * PITCH.columns };
}

// Every cell of the fixture, as the text to type, for `copies` copies. A name
// per copy adds three formulas that read the named range.
export function fixtureGrid(
  axis: Axis,
  copies: number,
  names: string[],
): string[][] {
  const rows = axis === 'rows' ? copies * PITCH.rows : 7;
  const cols = axis === 'rows' ? 12 : copies * PITCH.columns;
  const grid = Array.from({ length: rows }, () => Array<string>(cols).fill(''));
  for (let k = 0; k < copies; k += 1) {
    const { row, col } = copyOrigin(axis, k);
    const put = (dr: number, dc: number, text: string) => {
      grid[row - 1 + dr][col + dc] = text;
    };
    for (let i = 0; i < 5; i += 1)
      for (let j = 0; j < 3; j += 1) put(i, j, String(i * 3 + j + 1));
    const first = colName(col);
    const cell = (dr: number, dc: number) => a1(row - 1 + dr, col + dc);
    put(6, 4, `=SUM(${cell(0, 0)}:${cell(4, 2)})`);
    put(6, 5, `=${cell(2, 1)}`);
    put(6, 6, `=$${colName(col + 1)}$${row + 2}`);
    put(6, 7, `=SUM(${first}:${first})`);
    put(6, 8, `=SUM(${row + 1}:${row + 1})`);
    const name = names[k];
    if (name) {
      put(6, 9, `=SUM(${name})`);
      put(6, 10, `=ROWS(${name})`);
      put(6, 11, `=INDEX(${name},1,1)`);
    }
  }
  return grid;
}

// Tab and newline separated, every line with every field: dSheet's text paste
// skips a line that has fewer fields than the first one (paste-internals.ts),
// which Google does not, so a blank row is a row of tabs.
export function fixtureText(
  axis: Axis,
  copies: number,
  names: string[],
): string {
  return fixtureGrid(axis, copies, names)
    .map((r) => r.join('\t'))
    .join('\n');
}

const insert = (axis: Axis, at: string | number, count = 1): ParityStep => ({
  do: 'insert',
  axis,
  at: String(at),
  ...(count > 1 && { count }),
});

const del = (axis: Axis, at: string | number, count = 1): ParityStep => ({
  do: 'delete',
  axis,
  at: String(at),
  ...(count > 1 && { count }),
});

const undo: ParityStep = { do: 'undo' };

// Column letters of the first cell of copy `k`, plus an offset.
const colAt = (k: number, offset: number) =>
  colName(copyOrigin('columns', k).col + offset);

// The rows or columns the steps add, so the read covers the grown sheet.
function growth(steps: ParityStep[]): number {
  return steps.reduce(
    (n, s) => (s.do === 'insert' ? n + (s.count ?? 1) : n),
    0,
  );
}

function structureCase(p: {
  id: string;
  title: string;
  axis: Axis;
  copies: number;
  // in the order they run: last copy first, bottom or right first
  ops: ParityStep[];
  // a name per copy, made before any operation
  names?: string[];
}): ParityCase {
  const names = p.names ?? [];
  const named = names.length > 0;
  const grown = growth(p.ops);
  const read =
    p.axis === 'rows'
      ? `A1:${named ? 'L' : 'I'}${p.copies * PITCH.rows + grown}`
      : `A1:${colName(p.copies * PITCH.columns + grown - 1)}7`;
  return parityCase({
    id: `structure.reference.${p.id}`,
    title: p.title,
    ticket: TICKET,
    steps: [
      {
        do: 'paste-text',
        at: 'A1',
        text: fixtureText(p.axis, p.copies, names),
      },
      ...names.map(
        (name, k): ParityStep => ({
          do: 'name',
          name,
          at: `A${copyOrigin('rows', k).row}:C${copyOrigin('rows', k).row + 4}`,
        }),
      ),
      ...p.ops,
    ],
    read: [read],
  });
}

const BLOCK =
  'A1:C5 holds 1..15 by row, with SUM of it, a cell, an absolute cell, a whole column and a whole row under it';

export const STRUCTURE_CASES: ParityCase[] = [
  structureCase({
    id: 'insert-row',
    title: `insert one row, five copies of the fixture (${BLOCK}): above the block, inside it above row 3, just below it, far below at row 80, and inside it then undone`,
    axis: 'rows',
    copies: 5,
    ops: [
      insert('rows', 80), // far below: the fifth copy is above it and unmoved
      insert('rows', 43), // inside the fifth copy, undone
      undo,
      insert('rows', 26), // just below the third copy (rows 21 to 25)
      insert('rows', 13), // inside the second copy
      insert('rows', 1), // above the first copy
    ],
  }),
  structureCase({
    id: 'delete-row',
    title: `delete rows, five copies of the fixture (${BLOCK}): the first row, the middle row 3 that F and G refer to, the last row, all five rows, and the middle row then undone`,
    axis: 'rows',
    copies: 5,
    ops: [
      del('rows', 43), // middle of the fifth copy, undone
      undo,
      del('rows', 31, 5), // every row of the fourth copy's block
      del('rows', 25), // last row of the third copy
      del('rows', 13), // middle row of the second copy
      del('rows', 1), // first row of the first copy
    ],
  }),
  structureCase({
    id: 'insert-column',
    title: `insert one column, four copies of the fixture side by side (${BLOCK}): left of A, inside the block left of B, just right of the block, and inside it then undone`,
    axis: 'columns',
    copies: 4,
    ops: [
      insert('columns', colAt(3, 1)), // inside the fourth copy, undone
      undo,
      insert('columns', colAt(2, 3)), // just right of the third copy's block
      insert('columns', colAt(1, 1)), // inside the second copy
      insert('columns', colAt(0, 0)), // left of the first copy
    ],
  }),
  structureCase({
    id: 'delete-column',
    title: `delete columns, five copies of the fixture side by side (${BLOCK}): the first, middle and last column of the block, all of A:C, and the middle column then undone`,
    axis: 'columns',
    copies: 5,
    ops: [
      del('columns', colAt(4, 1)), // middle of the fifth copy, undone
      undo,
      del('columns', colAt(3, 0), 3), // every block column of the fourth copy
      del('columns', colAt(2, 2)), // last column of the third copy
      del('columns', colAt(1, 1)), // middle column of the second copy
      del('columns', colAt(0, 0)), // first column of the first copy
    ],
  }),
  structureCase({
    id: 'insert-multiple-rows',
    title: `insert several rows at once inside the block above row 3, four copies of the fixture (${BLOCK}): 1, 3 and 80 rows, and 3 rows then undone`,
    axis: 'rows',
    copies: 4,
    ops: [
      insert('rows', 33, 3), // fourth copy, undone
      undo,
      insert('rows', 23, 1), // third copy
      insert('rows', 13, 3), // second copy
      insert('rows', 3, 80), // first copy: the most dSheet can select in 84 rows
    ],
  }),
  structureCase({
    id: 'delete-multiple-rows',
    title: `delete several rows at once, four copies of the fixture (${BLOCK}): rows 2:4 together, rows 2 and 4 separately, all five rows, and rows 2:4 then undone`,
    axis: 'rows',
    copies: 4,
    ops: [
      del('rows', 32, 3), // fourth copy, undone
      undo,
      del('rows', 21, 5), // third copy: every row of the block
      del('rows', 14), // second copy: row 4 first, so row 2 keeps its number
      del('rows', 12),
      del('rows', 2, 3), // first copy: rows 2 to 4 together
    ],
  }),
  structureCase({
    id: 'delete-row-named-range',
    title: `a named range over each copy's block, five copies of the fixture (${BLOCK}), read by SUM, ROWS and INDEX of the name: delete a row inside, the first row, the last row, all five rows, and a row inside then undone`,
    axis: 'rows',
    copies: 5,
    names: ['NameInside', 'NameFirst', 'NameLast', 'NameAll', 'NameUndo'],
    ops: [
      del('rows', 43), // inside the fifth copy, undone
      undo,
      del('rows', 31, 5), // every row of the fourth copy's block
      del('rows', 25), // last row of the third copy
      del('rows', 11), // first row of the second copy
      del('rows', 3), // inside the first copy
    ],
  }),
];
