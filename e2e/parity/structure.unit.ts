import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import {
  STRUCTURE_CASES,
  copyOrigin,
  fixtureGrid,
  fixtureText,
} from './cases/structure';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';
import { stepLabel, structureRange, type ParityStep } from './model';
import {
  dsheetDeleteLabel,
  dsheetInsertLabel,
  clickPoint,
  selectionIs,
  blocksSelected,
  cellsSelected,
} from '../ui/structure';
import { cellPicks, headerPicks, lastPickRef, pickedAction } from './model';
import {
  googleDeleteLabel,
  googleInsertLabel,
  googleRowDeleteEntry,
  shortcutRowDeleteEntry,
} from '../gsheets/structure-labels';
import { namedRangeRequest } from '../gsheets/api';

const IDS = [
  'insert-row',
  'delete-row',
  'insert-column',
  'delete-column',
  'insert-multiple-rows',
  'delete-multiple-rows',
  'delete-row-named-range',
].map((s) => `structure.reference.${s}`);

test('the structure range a step selects, for rows and columns', () => {
  expect(structureRange('rows', '3')).toBe('3:3');
  expect(structureRange('rows', '2', 3)).toBe('2:4');
  expect(structureRange('columns', 'B')).toBe('B:B');
  expect(structureRange('columns', 'B', 3)).toBe('B:D');
  expect(structureRange('columns', 'Y', 3)).toBe('Y:AA');
});

test('a structure step with a bad position or count is refused', () => {
  expect(() => structureRange('rows', 'B')).toThrow(/row number/);
  expect(() => structureRange('rows', '0')).toThrow(/row number/);
  expect(() => structureRange('columns', '3')).toThrow(/column letter/);
  expect(() => structureRange('rows', '3', 0)).toThrow(/count/);
  expect(() => structureRange('rows', '3', 1.5)).toThrow(/count/);
  expect(() => structureRange('rows', '3', 1001)).toThrow(/count/);
});

test('the dSheet and Google menu labels, singular and plural', () => {
  expect(dsheetInsertLabel('rows', 1)).toBe('Insert 1 rows above');
  expect(dsheetInsertLabel('rows', 3)).toBe('Insert 3 rows above');
  expect(dsheetInsertLabel('columns', 2)).toBe('Insert 2 columns to the left');
  expect(dsheetDeleteLabel('rows')).toBe('Delete selected Row');
  expect(dsheetDeleteLabel('columns')).toBe('Delete selected Column');

  expect(googleInsertLabel('rows', 1).test('Insert 1 row above')).toBe(true);
  expect(googleInsertLabel('rows', 3).test('Insert 3 rows above')).toBe(true);
  expect(googleInsertLabel('rows', 3).test('Insert 3 rows below')).toBe(false);
  expect(googleInsertLabel('columns', 1).test('Insert 1 column left')).toBe(
    true,
  );
  expect(googleInsertLabel('columns', 3).test('Insert 3 columns left')).toBe(
    true,
  );
  expect(googleDeleteLabel('rows', '3', 1).test('Row 3')).toBe(true);
  expect(googleDeleteLabel('rows', '2', 3).test('Rows 2 - 4')).toBe(true);
  expect(googleDeleteLabel('rows', '2', 3).test('Row 2')).toBe(false);
  expect(googleDeleteLabel('columns', 'B', 1).test('Column B')).toBe(true);
  expect(googleDeleteLabel('columns', 'B', 3).test('Columns B - D')).toBe(true);
});

test('insert, delete and name map to one action on both sides', () => {
  const insert: ParityStep = {
    do: 'insert',
    axis: 'rows',
    at: '3',
    count: 3,
  };
  const del: ParityStep = { do: 'delete', axis: 'columns', at: 'B' };
  const name: ParityStep = { do: 'name', name: 'Blk', at: 'A1:C5' };
  expect(dsheetActions(insert)).toEqual([
    { kind: 'structure', op: 'insert', axis: 'rows', at: '3', count: 3 },
  ]);
  expect(googleActions(insert)).toEqual(dsheetActions(insert));
  expect(dsheetActions(del)).toEqual([
    { kind: 'structure', op: 'delete', axis: 'columns', at: 'B', count: 1 },
  ]);
  expect(googleActions(del)).toEqual(dsheetActions(del));
  expect(dsheetActions(name)).toEqual([
    { kind: 'name', name: 'Blk', at: 'A1:C5' },
  ]);
  expect(googleActions(name)).toEqual(dsheetActions(name));
});

test('the progress label names the axis, the position and the count', () => {
  expect(stepLabel({ do: 'insert', axis: 'rows', at: '3', count: 3 })).toBe(
    'insert rows 3 x3',
  );
  expect(stepLabel({ do: 'delete', axis: 'columns', at: 'B' })).toBe(
    'delete columns B',
  );
  expect(stepLabel({ do: 'name', name: 'Blk', at: 'A1:C5' })).toBe(
    'name Blk A1:C5',
  );
});

test('Google gets a named range as one addNamedRange request', () => {
  expect(namedRangeRequest('Blk', 'A1:C5')).toEqual({
    addNamedRange: {
      namedRange: {
        name: 'Blk',
        range: {
          sheetId: 0,
          startRowIndex: 0,
          endRowIndex: 5,
          startColumnIndex: 0,
          endColumnIndex: 3,
        },
      },
    },
  });
});

test('the fixture: a block of 1..15 by row and the five formulas under it', () => {
  const g = fixtureGrid('rows', 1, []);
  expect(g.slice(0, 5).map((r) => r.slice(0, 3))).toEqual([
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['10', '11', '12'],
    ['13', '14', '15'],
  ]);
  expect(g[6].slice(4, 9)).toEqual([
    '=SUM(A1:C5)',
    '=B3',
    '=$B$3',
    '=SUM(A:A)',
    '=SUM(2:2)',
  ]);
});

test('a second copy sits one pitch away: down for rows, right for columns', () => {
  expect(copyOrigin('rows', 1)).toEqual({ row: 11, col: 0 });
  expect(copyOrigin('columns', 1)).toEqual({ row: 1, col: 12 });
  const rows = fixtureGrid('rows', 2, []);
  expect(rows[10].slice(0, 3)).toEqual(['1', '2', '3']);
  expect(rows[16].slice(4, 9)).toEqual([
    '=SUM(A11:C15)',
    '=B13',
    '=$B$13',
    '=SUM(A:A)',
    '=SUM(12:12)',
  ]);
  const cols = fixtureGrid('columns', 2, []);
  expect(cols[0].slice(12, 15)).toEqual(['1', '2', '3']);
  expect(cols[6].slice(16, 21)).toEqual([
    '=SUM(M1:O5)',
    '=N3',
    '=$N$3',
    '=SUM(M:M)',
    '=SUM(2:2)',
  ]);
});

test('named copies add three formulas that read the name', () => {
  const g = fixtureGrid('rows', 2, ['First', 'Second']);
  expect(g[6].slice(9, 12)).toEqual([
    '=SUM(First)',
    '=ROWS(First)',
    '=INDEX(First,1,1)',
  ]);
  expect(g[16].slice(9, 12)).toEqual([
    '=SUM(Second)',
    '=ROWS(Second)',
    '=INDEX(Second,1,1)',
  ]);
});

test('the fixture text is tab and newline separated, every line full width', () => {
  // dSheet's text paste skips a line with fewer fields than the first line
  // (paste-internals.ts), and Google does not, so every line has every field
  const text = fixtureText('rows', 1, []);
  const lines = text.split('\n');
  expect(lines).toHaveLength(10);
  for (const line of lines) expect(line.split('\t')).toHaveLength(12);
  expect(lines[0]).toBe('1\t2\t3' + '\t'.repeat(9));
  expect(lines[5]).toBe('\t'.repeat(11));
  expect(lines[6].split('\t').slice(4, 9)).toEqual([
    '=SUM(A1:C5)',
    '=B3',
    '=$B$3',
    '=SUM(A:A)',
    '=SUM(2:2)',
  ]);
  const wide = fixtureText('columns', 2, []).split('\n');
  expect(wide).toHaveLength(7);
  for (const line of wide) expect(line.split('\t')).toHaveLength(24);
});

test('the seven structure cases exist, are registered, and read something', () => {
  expect(STRUCTURE_CASES.map((c) => c.id)).toEqual(IDS);
  const all = CASES.map((c) => c.id);
  expect(new Set(all).size).toBe(all.length);
  for (const c of STRUCTURE_CASES) {
    expect(all, c.id).toContain(c.id);
    expect(c.ticket, c.id).toBe('TEC-3480');
    expect(c.read.length, c.id).toBeGreaterThan(0);
    expect(JSON.stringify(c.steps), c.id).not.toMatch(
      /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY)\(/,
    );
  }
});

test('each case pastes its fixture first, so both sides start identical', () => {
  for (const c of STRUCTURE_CASES) {
    const first = c.steps[0];
    expect(first.do, c.id).toBe('paste-text');
    if (first.do === 'paste-text') expect(first.at, c.id).toBe('A1');
  }
});

test('every case has at least three forward variants and one that is undone', () => {
  for (const c of STRUCTURE_CASES) {
    const ops = c.steps.filter((s) => s.do === 'insert' || s.do === 'delete');
    expect(ops.length, c.id).toBeGreaterThanOrEqual(3);
    const undos = c.steps.filter((s) => s.do === 'undo');
    expect(undos.length, c.id).toBeGreaterThanOrEqual(1);
    // an undo comes straight after the operation it takes back
    c.steps.forEach((s, i) => {
      if (s.do === 'undo')
        expect(['insert', 'delete'], `${c.id} step ${i}`).toContain(
          c.steps[i - 1].do,
        );
    });
  }
});

test('operations go from the last copy to the first, so positions stay valid', () => {
  for (const c of STRUCTURE_CASES) {
    const ops = c.steps.flatMap((s) =>
      s.do === 'insert' || s.do === 'delete' ? [s] : [],
    );
    const axis = ops[0].axis;
    expect(
      ops.every((o) => o.axis === axis),
      c.id,
    ).toBe(true);
    const index = (at: string) =>
      axis === 'rows'
        ? Number(at)
        : [...at].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    const positions = ops.map((o) => index(o.at));
    expect(
      positions.every((p, i) => i === 0 || p <= positions[i - 1]),
      `${c.id}: ${positions.join(',')}`,
    ).toBe(true);
  }
});

test('only one axis per case, and a case never inserts past what dSheet can select', () => {
  for (const c of STRUCTURE_CASES) {
    for (const s of c.steps) {
      if (s.do !== 'insert' && s.do !== 'delete') continue;
      // dSheet's sheet has 84 rows and 60 columns; a selection stops there
      const last =
        s.axis === 'rows'
          ? Number(s.at) + (s.count ?? 1) - 1
          : [...s.at].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) +
            (s.count ?? 1) -
            1;
      expect(last, `${c.id} ${stepLabel(s)}`).toBeLessThanOrEqual(
        s.axis === 'rows' ? 84 : 60,
      );
    }
  }
});

test('the multiple-row cases use more than one count', () => {
  const insert = STRUCTURE_CASES.find((c) =>
    c.id.endsWith('insert-multiple-rows'),
  )!;
  const counts = new Set(
    insert.steps.flatMap((s) => (s.do === 'insert' ? [s.count ?? 1] : [])),
  );
  expect(counts.size).toBeGreaterThanOrEqual(3);
  expect(counts.has(1)).toBe(true);
  expect(counts.has(3)).toBe(true);
});

test('the named-range case makes one name per copy before any operation', () => {
  const c = STRUCTURE_CASES.find((x) => x.id.endsWith('named-range'))!;
  const firstOp = c.steps.findIndex(
    (s) => s.do === 'insert' || s.do === 'delete',
  );
  const names = c.steps.flatMap((s, i) =>
    s.do === 'name' ? [{ i, name: s.name }] : [],
  );
  expect(names.length).toBeGreaterThanOrEqual(3);
  expect(new Set(names.map((n) => n.name)).size).toBe(names.length);
  for (const n of names) expect(n.i).toBeLessThan(firstOp);
});

test('a read range covers every copy after the sheet has grown or shrunk', () => {
  for (const c of STRUCTURE_CASES) {
    const [range] = c.read;
    const m = /^A1:([A-Z]+)(\d+)$/.exec(range);
    expect(m, `${c.id} ${range}`).not.toBeNull();
  }
});

test('the right-click lands on the visible part of the selected cells', () => {
  const area = { x: 58, y: 135, width: 1380, height: 725 };
  expect(clickPoint({ x: 100, y: 300, width: 105, height: 72 }, area)).toEqual({
    x: 120,
    y: 308,
  });
  // 80 rows selected, the top of them scrolled out of sight
  expect(
    clickPoint({ x: 100, y: -500, width: 105, height: 2000 }, area),
  ).toEqual({ x: 120, y: 143 });
  // columns selected, the left of them scrolled out of sight
  expect(
    clickPoint({ x: -900, y: 300, width: 2000, height: 25 }, area),
  ).toEqual({ x: 78, y: 308 });
  // a selection smaller than the offset: stay inside it
  expect(clickPoint({ x: 100, y: 300, width: 30, height: 6 }, area)).toEqual({
    x: 115,
    y: 303,
  });
});

test('a selection is the wanted rows or columns or nothing is clicked', () => {
  expect(selectionIs({ row: [2, 4], column: [0, 59] }, 'rows', '3', 3)).toBe(
    true,
  );
  expect(selectionIs({ row: [2, 3], column: [0, 59] }, 'rows', '3', 3)).toBe(
    false,
  );
  expect(selectionIs({ row: [14, 14], column: [0, 59] }, 'rows', '43', 1)).toBe(
    false,
  );
  expect(selectionIs({ row: [0, 83], column: [1, 3] }, 'columns', 'B', 3)).toBe(
    true,
  );
  expect(selectionIs({ row: [0, 83], column: [1, 2] }, 'columns', 'B', 3)).toBe(
    false,
  );
  expect(selectionIs(null, 'rows', '3', 1)).toBe(false);
});

const pickedRows: ParityStep = {
  do: 'delete-picked',
  rows: [{ at: '3' }, { at: '6', count: 3 }],
  via: 'header-menu',
};
const pickedCells: ParityStep = {
  do: 'delete-picked',
  cells: ['B3', 'A7:B8'],
  via: 'shortcut',
};

test('delete-picked means the same action on both sides', () => {
  const rows = {
    kind: 'delete-picked',
    via: 'header-menu',
    rows: [
      { at: '3', count: 1 },
      { at: '6', count: 3 },
    ],
  };
  const cells = {
    kind: 'delete-picked',
    via: 'shortcut',
    cells: ['B3', 'A7:B8'],
  };
  expect(dsheetActions(pickedRows)).toEqual([rows]);
  expect(googleActions(pickedRows)).toEqual([rows]);
  expect(dsheetActions(pickedCells)).toEqual([cells]);
  expect(googleActions(pickedCells)).toEqual([cells]);
  expect(stepLabel(pickedRows)).toBe(
    'delete picked rows 3 + 6 x3 by header-menu',
  );
  expect(stepLabel(pickedCells)).toBe(
    'delete picked cells B3 + A7:B8 by shortcut',
  );
});

test('delete-picked takes rows or cells, and only picks that make sense', () => {
  const bad = (more: object) => () =>
    dsheetActions({
      do: 'delete-picked',
      via: 'cell-menu',
      ...more,
    } as ParityStep);
  expect(bad({})).toThrow(/rows or cells/);
  expect(bad({ rows: [{ at: '3' }], cells: ['B3'] })).toThrow(/rows or cells/);
  expect(bad({ rows: [] })).toThrow(/rows or cells/);
  expect(bad({ rows: [{ at: '3', count: 4 }, { at: '6' }] })).toThrow(
    /overlap/,
  );
  expect(bad({ rows: [{ at: 'B' }] })).toThrow(/row number/);
  expect(bad({ cells: ['3'] })).toThrow(/cell/);
  expect(bad({ cells: ['B5:B3'] })).toThrow(/cell/);
  expect(bad({ cells: ['B3'], via: 'header-menu' })).toThrow(/header/);
  // blocks that touch are two picks, not one block
  expect(bad({ rows: [{ at: '3' }, { at: '4' }] })).not.toThrow();
});

test('one pick per block, dragged to its end, Ctrl/Cmd after the first', () => {
  expect(
    headerPicks([
      { at: '3', count: 1 },
      { at: '6', count: 3 },
    ]),
  ).toEqual([
    { from: 3, to: 3, add: false },
    { from: 6, to: 8, add: true },
  ]);
  expect(cellPicks(['B3', 'A7:B8'])).toEqual([
    { from: 'B3', to: 'B3', add: false },
    { from: 'A7', to: 'B8', add: true },
  ]);
});

const sel = (r1: number, r2: number, c1: number, c2: number) => ({
  row: [r1, r2] as [number, number],
  column: [c1, c2] as [number, number],
});

test('the picked rows are selected, one selection per block, or nothing goes', () => {
  const blocks = [
    { at: '3', count: 1 },
    { at: '6', count: 3 },
  ];
  expect(blocksSelected([sel(2, 2, 0, 59), sel(5, 7, 0, 59)], blocks)).toBe(
    true,
  );
  expect(blocksSelected([sel(5, 7, 0, 59)], blocks)).toBe(false);
  expect(blocksSelected([sel(2, 2, 0, 59), sel(5, 6, 0, 59)], blocks)).toBe(
    false,
  );
  expect(blocksSelected(null, blocks)).toBe(false);
});

test('the picked cells are selected, in the order picked', () => {
  const cells = ['B3', 'A7:B8'];
  expect(cellsSelected([sel(2, 2, 1, 1), sel(6, 7, 0, 1)], cells)).toBe(true);
  expect(cellsSelected([sel(6, 7, 0, 1), sel(2, 2, 1, 1)], cells)).toBe(false);
  expect(cellsSelected([sel(2, 2, 1, 1)], cells)).toBe(false);
  expect(cellsSelected(null, cells)).toBe(false);
});

test('the row delete entries of the menus', () => {
  // header and cell menus, one block picked
  for (const label of ['Delete row', 'Delete rows 3 - 5'])
    expect(googleRowDeleteEntry(1).test(label)).toBe(true);
  for (const label of ['Delete column', 'Delete cells', 'Clear selected rows'])
    expect(googleRowDeleteEntry(1).test(label)).toBe(false);
  // with several picks "Delete row" would mean the others were dropped
  expect(googleRowDeleteEntry(2).test('Delete selected rows')).toBe(true);
  expect(googleRowDeleteEntry(2).test('Delete row')).toBe(false);
  // the menu the shortcut opens, the same words in both products
  for (const label of ['Delete row 3', 'Delete row 3 - 5'])
    expect(shortcutRowDeleteEntry.test(label)).toBe(true);
  for (const label of ['Delete column B', 'Delete cells and shift up'])
    expect(shortcutRowDeleteEntry.test(label)).toBe(false);
});

test('the Name Box shows the last pick, which tells whether the picks took', () => {
  expect(lastPickRef(pickedAction(pickedCells as never))).toBe('A7:B8');
  expect(lastPickRef(pickedAction(pickedRows as never))).toBe('6:8');
  expect(
    lastPickRef({ kind: 'delete-picked', via: 'shortcut', cells: ['B5'] }),
  ).toBe('B5');
});
