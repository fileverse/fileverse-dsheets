import { beforeAll, describe, expect, it } from 'vitest';
import { PositionIndex } from './position-index';
import { RangeBook, toEngineEntry, toStoreRanges } from './range-sync';
import * as Y from 'yjs';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  handleBold,
  handleBorder,
  handleClearFormat,
} from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore, initSheet } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  cellOf,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

describe('range conversions', () => {
  const index = new PositionIndex();
  index.setOrder('T', 'rows', ['a', 'b', 'c']);
  index.setOrder('T', 'cols', ['x', 'y']);

  it('turn a format range and both border shapes into store entries and back', () => {
    const format = { row: [0, 1], column: [0, 1], bl: 1 };
    const [stored] = toStoreRanges('format', format, 'T', index);
    expect(stored.range).toEqual({
      kind: 'cells',
      r1: 'a',
      r2: 'b',
      c1: 'x',
      c2: 'y',
    });
    expect(toEngineEntry({ ...stored, seq: 1 }, 'T', index)).toEqual(format);
    const cell = {
      rangeType: 'cell',
      value: { row_index: 2, col_index: 1, l: { style: 1 } },
    };
    const [border] = toStoreRanges('border', cell, 'T', index);
    expect(toEngineEntry({ ...border, seq: 1 }, 'T', index)).toEqual(cell);
    const multi = {
      rangeType: 'range',
      borderType: 'border-all',
      range: [
        { row: [0, 0], column: [0, 0] },
        { row: [2, 2], column: [1, 1] },
      ],
    };
    expect(toStoreRanges('border', multi, 'T', index)).toHaveLength(2);
  });

  it('diffs two engine lists into deletes and adds, by value', () => {
    const book = new RangeBook();
    const entry = { row: [0, 2], column: [0, 1], bl: 1 };
    const [drawn] = toStoreRanges('format', entry, 'T', index);
    book.load('T', { r1: { ...drawn, seq: 1 } });
    const split = [
      { row: [0, 0], column: [0, 1], bl: 1 },
      { row: [1, 2], column: [0, 1], bl: 1 },
    ];
    const commands = book.diff('T', 'format', [entry], split, index);
    expect(commands.map((c) => c.op)).toEqual([
      'deleteRange',
      'setRange',
      'setRange',
    ]);
    expect(commands[0]).toMatchObject({ id: 'r1' });
    expect(book.diff('T', 'format', [entry], [entry], index)).toEqual([]);
  });
});

beforeAll(loadEngineLocale);
const select = (
  d: Context,
  row: [number, number],
  column: [number, number],
) => {
  d.luckysheet_select_save = [
    { row, column, row_focus: row[0], column_focus: column[0] } as never,
  ];
};
const bold =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    select(d, row, column);
    handleBold(d, { innerText: '' } as never);
  };
/** A config list as the store sees it: selection focus keys are not stored. */
const listOf = (engine: BoundEngine, key: 'cellFormatRanges' | 'borderInfo') =>
  [...((engine.ctx.luckysheetfile[0].config?.[key] as unknown[]) ?? [])]
    .map((entry) =>
      JSON.stringify(entry, (k, v) =>
        k === 'row_focus' || k === 'column_focus' ? undefined : v,
      ),
    )
    .sort();

describe('format ranges and borders through the store', () => {
  it('bold over empty cells, un-bold one cell and clear one cell show the same on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'x'));
    a.edit(bold([0, 2], [0, 1]));
    a.edit(bold([1, 1], [0, 0]));
    a.edit((d) => {
      select(d, [0, 0], [0, 0]);
      handleClearFormat(d);
    });
    expect(a.events).toEqual([]);
    sync();
    await b.binding.idle();
    expect(gridOf(b)).toEqual(gridOf(a));
    expect(listOf(b, 'cellFormatRanges')).toEqual(
      listOf(a, 'cellFormatRanges'),
    );
    expect(cellOf(b, 2, 1)).toMatchObject({ bl: 1 });
    expect(cellOf(b, 1, 0)).toMatchObject({ bl: 0 });
  });

  it('a border reaches the other engine and survives a reload', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => {
      select(d, [0, 1], [0, 1]);
      handleBorder(d, 'border-all');
    });
    expect(a.events).toEqual([]);
    sync();
    await b.binding.idle();
    expect(listOf(b, 'borderInfo')).toEqual(listOf(a, 'borderInfo'));
    const reloaded = await bindEngine(a.doc);
    expect(listOf(reloaded, 'borderInfo')).toEqual(listOf(a, 'borderInfo'));
  });

  it('loads a cell inside a format range with the store resolution: own keys beat the range', async () => {
    const doc = new Y.Doc();
    initSheet(doc, 'sheet1', [
      {
        id: 's1',
        name: 'Sheet1',
        rows: ['r0', 'r1', 'r2'],
        cols: ['c0', 'c1'],
      },
    ]);
    const store = createSheetStore(doc, 'sheet1', { getFingerprint: () => '' });
    store.apply([
      {
        op: 'setRange',
        tab: 's1',
        id: 'g1',
        kind: 'format',
        props: { bg: '#ff0000', bl: 1 },
        range: { kind: 'cells', r1: 'r0', r2: 'r2', c1: 'c0', c2: 'c1' },
      },
      {
        op: 'setFormat',
        tab: 's1',
        cells: [{ row: 'r1', col: 'c0', props: { bg: '#00ff00' } }],
      },
      {
        op: 'setCells',
        tab: 's1',
        cells: [{ row: 'r1', col: 'c0', content: { v: 5 } }],
      },
    ]);
    store.destroy();
    const engine = await bindEngine(doc);
    expect(cellOf(engine, 1, 0)).toMatchObject({ v: 5, bg: '#00ff00', bl: 1 });
    expect(cellOf(engine, 2, 1)).toMatchObject({ bg: '#ff0000', bl: 1 });
    expect(engine.ctx.luckysheetfile[0].config?.cellFormatRanges).toHaveLength(
      1,
    );
  });
});
