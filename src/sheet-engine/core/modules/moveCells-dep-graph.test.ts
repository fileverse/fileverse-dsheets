/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { onCellsMoveEnd } from './moveCells';
import { updateCell } from './cell';
import { groupValuesRefresh, runFormulaEvalChunk } from './formula';

const fakeDocument = {
  getElementById: () => null,
  querySelector: () => null,
};

beforeAll(() => {
  loadLocale('en');
  // The drag handler looks up DOM nodes; none exist here.
  vi.stubGlobal('document', fakeDocument);
});
afterAll(() => vi.unstubAllGlobals());

// TEC-3426: dragging cells moves formulas without evaluating them, like cell
// shift (K62). Their edges in the dependency index stayed keyed by the cells
// they left, and the cycle check followed them: a formula could show #CIRC!
// with no cycle.

const makeCtx = () => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data: Array.from({ length: 8 }, () => Array(10).fill(null)),
      config: {},
      calcChain: [],
      row: 8,
      column: 10,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

const settle = (ctx: any) => {
  while (ctx.formulaAsyncEval) {
    if (runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 50)) {
      ctx.formulaAsyncEval = null;
      ctx.isFormulaCalculating = false;
    }
  }
  groupValuesRefresh(ctx);
};

const commit = (ctx: any, r: number, c: number, value: unknown) => {
  updateCell(ctx, r, c, null, value);
  settle(ctx);
};

const shown = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c]?.v;
const formula = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c]?.f;

const CELL = 20;

/** Drags the selected cell to row `toRow`, column `toCol` (grid with no headers, 20px cells). */
const dragTo = (ctx: any, from: [number, number], to: [number, number]) => {
  ctx.rowHeaderWidth = 0;
  ctx.columnHeaderHeight = 0;
  ctx.toolbarHeight = 0;
  ctx.calculatebarHeight = 0;
  ctx.visibledatarow = Array.from({ length: 8 }, (_, i) => (i + 1) * CELL);
  ctx.visibledatacolumn = Array.from({ length: 10 }, (_, i) => (i + 1) * CELL);
  ctx.luckysheet_select_save = [
    {
      row: [from[0], from[0]],
      column: [from[1], from[1]],
      row_focus: from[0],
      column_focus: from[1],
    },
  ];
  ctx.luckysheet_cell_selected_move = true;
  ctx.luckysheet_cell_selected_move_index = from;
  const container: any = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 10000,
      height: 10000,
    }),
    ownerDocument: fakeDocument,
    querySelector: () => null,
  };
  const scroll: any = { scrollLeft: 0, scrollTop: 0 };
  const e: any = {
    pageX: to[1] * CELL + CELL / 2,
    pageY: to[0] * CELL + CELL / 2,
  };
  onCellsMoveEnd(
    ctx,
    { dragCellStartPos: undefined } as any,
    e,
    scroll,
    scroll,
    container,
  );
};

describe('dragging cells keeps no stale dependency edges', () => {
  it('a formula dragged off B1 does not make a later formula on B1 look like a cycle', () => {
    // B1 =D1 is dragged to B3. D1 =SUM(B1:B1) then reads the empty B1.
    const ctx = makeCtx();
    commit(ctx, 0, 1, '=D1');
    dragTo(ctx, [0, 1], [2, 1]);
    expect(formula(ctx, 2, 1)).toBe('=D1');
    expect(formula(ctx, 0, 1)).toBeUndefined();
    commit(ctx, 0, 3, '=SUM(B1:B1)');

    expect(shown(ctx, 0, 3)).toBe(0);
  });

  it('drops the index and clears the flag, so the next pass rebuilds it', () => {
    const ctx = makeCtx();
    commit(ctx, 0, 1, '=D1');
    expect(ctx.formulaCache.depsByCell.size).toBeGreaterThan(0);

    dragTo(ctx, [0, 1], [2, 1]);

    expect(ctx.formulaCache.depsByCell.size).toBe(0);
    expect(ctx.formulaCache.revDepsByCell.size).toBe(0);
    expect(ctx.formulaCache.depGraphComplete).toBe(false);
  });
});
