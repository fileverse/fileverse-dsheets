import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { setConditionRules } from '../sheet-engine/core/modules/ConditionFormat';
import { mergeCells } from '../sheet-engine/core/modules/merge';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import {
  handleBold,
  handleClearFormat,
} from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { stable } from './range-sync';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Insert = {
  type: 'row' | 'column';
  index: number;
  count: number;
  direction: 'lefttop' | 'rightbottom';
  templateSourceRows?: number[];
};

const sheetOf = (ctx: Context) => ctx.luckysheetfile[0];

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/**
 * Runs `setup` on A and sends it, then an insert on A. Returns what the
 * engine alone shows right after the insert, and the same view of A after the
 * echo, of B and of a reopened sheet.
 */
async function afterInsert(
  rows: number,
  cols: number,
  setup: (d: Context) => void,
  insert: Insert,
  view: (ctx: Context) => unknown,
) {
  const { a, b, sync } = await makeBoundPair(rows, cols);
  a.edit(setup);
  sync();
  await a.binding.idle();
  await b.binding.idle();
  let alone: unknown = null;
  a.edit((d) => {
    insertRowCol(d, { ...insert, id: d.currentSheetId } as never);
    alone = JSON.parse(JSON.stringify(view(d)));
  });
  await a.binding.idle();
  sync();
  await a.binding.idle();
  await b.binding.idle();
  const again = await reopened(a);
  return {
    alone,
    a: view(a.ctx),
    b: view(b.ctx),
    reopen: view(again.ctx),
    events: [...a.events, ...b.events, ...again.events],
  };
}

const cellBorder = (r: number, c: number) => ({
  rangeType: 'cell',
  value: {
    row_index: r,
    col_index: c,
    l: { style: 1, color: '#000' },
    r: { style: 1, color: '#000' },
    t: { style: 1, color: '#000' },
    b: { style: 1, color: '#000' },
  },
});

/** Cell borders as a paste of bordered cells leaves them in `config.borderInfo`. */
const pasteBorders = (d: Context) => {
  const sheet = sheetOf(d);
  const list = [
    ...((sheet.config?.borderInfo ?? []) as unknown[]),
    cellBorder(3, 0),
    cellBorder(3, 1),
  ];
  sheet.config = { ...sheet.config, borderInfo: list } as never;
  if (d.currentSheetId === sheet.id) d.config = sheet.config as never;
};

const borderCells = (ctx: Context) =>
  (
    (sheetOf(ctx).config?.borderInfo ?? []) as Array<{
      value: { row_index: number; col_index: number };
    }>
  )
    .map((b) => `${b.value.row_index}_${b.value.col_index}`)
    .sort();

describe('cell borders the engine copies into an inserted row', () => {
  const cases: Array<[string, Insert]> = [
    [
      'insert below from the row menu (templates)',
      {
        type: 'row',
        index: 3,
        count: 1,
        direction: 'rightbottom',
        templateSourceRows: [3],
      },
    ],
    [
      'insert above from the row menu (templates)',
      {
        type: 'row',
        index: 3,
        count: 1,
        direction: 'lefttop',
        templateSourceRows: [3],
      },
    ],
    [
      'insert a row from the cell menu (no templates)',
      { type: 'row', index: 3, count: 1, direction: 'rightbottom' },
    ],
  ];
  for (const [name, insert] of cases)
    it(`${name}: kept after the echo, on the other engine and on reopen`, async () => {
      const seen = await afterInsert(10, 4, pasteBorders, insert, borderCells);
      expect(seen.alone).toEqual(['3_0', '3_1', '4_0', '4_1']);
      expect(seen.a).toEqual(seen.alone);
      expect(seen.b).toEqual(seen.alone);
      expect(seen.reopen).toEqual(seen.alone);
      expect(seen.events).toEqual([]);
    });
});

const dialog = (value: string) => ({
  rulesType: 'greaterThan',
  rulesValue: value,
  textColor: { check: true, color: '#ff0000' },
  cellColor: { check: false, color: '#ffffff' },
  betweenValue: { value1: '', value2: '' },
  dateValue: '',
  repeatValue: '0',
  projectValue: '10',
  font: {},
});

const addRule =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
    setConditionRules(d, {}, {}, {}, dialog('3'));
  };

const ruleCells = (ctx: Context) =>
  (
    (sheetOf(ctx).luckysheet_conditionformat_save ?? []) as Array<{
      cellrange: Array<{ row: number[]; column: number[] }>;
    }>
  ).map((rule) => rule.cellrange.map((x) => [x.row, x.column]));

describe('conditional formats the engine extends over an inserted row or column', () => {
  const cases: Array<[string, [number, number], [number, number], Insert]> = [
    [
      'a column inserted left of the first column',
      [0, 4],
      [2, 4],
      { type: 'column', index: 2, count: 1, direction: 'lefttop' },
    ],
    [
      'a row inserted above the first row',
      [2, 6],
      [0, 1],
      { type: 'row', index: 2, count: 1, direction: 'lefttop' },
    ],
    [
      'a row inserted below a one-row rule',
      [5, 5],
      [0, 2],
      { type: 'row', index: 5, count: 1, direction: 'rightbottom' },
    ],
    [
      'a column inserted right of a one-column rule',
      [1, 4],
      [3, 3],
      { type: 'column', index: 3, count: 1, direction: 'rightbottom' },
    ],
    [
      'two rows inserted inside a rule',
      [2, 6],
      [0, 1],
      { type: 'row', index: 4, count: 2, direction: 'lefttop' },
    ],
  ];
  for (const [name, rows, cols, insert] of cases)
    it(`${name}: kept after the echo, on the other engine and on reopen`, async () => {
      const seen = await afterInsert(
        12,
        8,
        addRule(rows, cols),
        insert,
        ruleCells,
      );
      expect(seen.a).toEqual(seen.alone);
      expect(seen.b).toEqual(seen.alone);
      expect(seen.reopen).toEqual(seen.alone);
      expect(seen.events).toEqual([]);
    });
});

const mergesOf = (ctx: Context) => sheetOf(ctx).config?.merge ?? {};

describe('a merge the engine extends over an inserted row or column', () => {
  const cases: Array<[string, [number, number], [number, number], Insert]> = [
    [
      'a row inserted below a one-row merge',
      [5, 5],
      [0, 2],
      { type: 'row', index: 5, count: 1, direction: 'rightbottom' },
    ],
    [
      'a column inserted right of a one-column merge',
      [1, 3],
      [2, 2],
      { type: 'column', index: 2, count: 1, direction: 'rightbottom' },
    ],
    [
      'a row inserted inside a merge',
      [2, 4],
      [0, 1],
      { type: 'row', index: 3, count: 1, direction: 'lefttop' },
    ],
    [
      'a row inserted above a merge',
      [2, 4],
      [0, 1],
      { type: 'row', index: 2, count: 1, direction: 'lefttop' },
    ],
  ];
  for (const [name, row, column, insert] of cases)
    it(`${name}: kept after the echo, on the other engine and on reopen`, async () => {
      const seen = await afterInsert(
        10,
        6,
        (d) => mergeCells(d, TAB, [{ row, column }] as never, 'merge-all'),
        insert,
        mergesOf,
      );
      expect(seen.a).toEqual(seen.alone);
      expect(seen.b).toEqual(seen.alone);
      expect(seen.reopen).toEqual(seen.alone);
      expect(seen.events).toEqual([]);
    });
});

/** Rows 2 and 3 typed in and bolded; the engine copies the style into an inserted row's empty cells. */
const boldTypedRows = (d: Context) => {
  updateCell(d, 2, 0, null, 'x');
  updateCell(d, 3, 0, null, 'y');
  updateCell(d, 3, 1, null, 'z');
  d.luckysheet_select_save = [
    { row: [2, 3], column: [0, 1], row_focus: 2, column_focus: 0 } as never,
  ];
  handleBold(d, { innerText: '' } as never);
};

/** What the format ranges give each cell, later entries winning as the engine draws them. */
const rangeFormats = (ctx: Context) => {
  const out: Record<string, string> = {};
  const list = (sheetOf(ctx).config?.cellFormatRanges ?? []) as Array<{
    row: number[];
    column: number[];
  }>;
  const props = new Map<string, Record<string, unknown>>();
  for (const { row, column, ...style } of list)
    for (let r = row[0]; r <= row[1]; r += 1)
      for (let c = column[0]; c <= column[1]; c += 1)
        props.set(`${r}_${c}`, { ...props.get(`${r}_${c}`), ...style });
  for (const [cell, style] of [...props].sort()) out[cell] = stable(style);
  return out;
};

describe('format ranges the engine copies into an inserted row', () => {
  const cases: Array<[string, Insert]> = [
    [
      'insert below from the row menu (templates)',
      {
        type: 'row',
        index: 3,
        count: 1,
        direction: 'rightbottom',
        templateSourceRows: [3],
      },
    ],
    [
      'insert below from the cell menu (no templates)',
      { type: 'row', index: 3, count: 1, direction: 'rightbottom' },
    ],
    [
      'insert above from the cell menu (no templates)',
      { type: 'row', index: 3, count: 1, direction: 'lefttop' },
    ],
  ];
  for (const [name, insert] of cases)
    it(`${name}: kept after the echo, on the other engine and on reopen`, async () => {
      const seen = await afterInsert(
        10,
        4,
        boldTypedRows,
        insert,
        rangeFormats,
      );
      const row = insert.direction === 'rightbottom' ? 4 : 3;
      expect(seen.alone).toMatchObject({
        [`${row}_0`]: expect.stringContaining('"bl":1'),
        [`${row}_1`]: expect.stringContaining('"bl":1'),
      });
      expect(seen.a).toEqual(seen.alone);
      expect(seen.b).toEqual(seen.alone);
      expect(seen.reopen).toEqual(seen.alone);
      expect(seen.events).toEqual([]);
    });

  it('two inserted rows whose ranges the engine merges, then format changes over them, show the same on both engines and on reopen', async () => {
    const { a, b, sync } = await makeBoundPair(10, 4);
    const settle = async () => {
      await a.binding.idle();
      sync();
      await a.binding.idle();
      await b.binding.idle();
    };
    a.edit((d) => updateCell(d, 3, 0, null, 'x'));
    await settle();
    let merged: unknown = null;
    for (const index of [3, 4]) {
      a.edit((d) => {
        insertRowCol(d, {
          type: 'row',
          index,
          count: 1,
          direction: 'rightbottom',
          id: d.currentSheetId,
        } as never);
        merged = sheetOf(d).config?.cellFormatRanges;
      });
      await settle();
    }
    expect(merged).toMatchObject([{ row: [4, 5], column: [0, 0] }]);
    const edits: Array<[[number, number], (d: Context) => void]> = [
      [[4, 5], (d) => handleBold(d, { innerText: '' } as never)],
      [[4, 4], handleClearFormat],
    ];
    for (const [row, edit] of edits) {
      let alone: unknown = null;
      a.edit((d) => {
        d.luckysheet_select_save = [
          { row, column: [0, 0], row_focus: row[0], column_focus: 0 } as never,
        ];
        edit(d);
        alone = rangeFormats(d);
      });
      await settle();
      const again = await reopened(a);
      expect(rangeFormats(a.ctx)).toEqual(alone);
      expect(rangeFormats(b.ctx)).toEqual(alone);
      expect(rangeFormats(again.ctx)).toEqual(alone);
      expect([...a.events, ...b.events, ...again.events]).toEqual([]);
    }
  });
});
