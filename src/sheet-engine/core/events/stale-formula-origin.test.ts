/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from '../modules/cell';
import { changeSheet } from '../modules/sheet';
import {
  handleColFreezeHandleMouseDown,
  handleRowFreezeHandleMouseDown,
} from './mouse';

beforeAll(() => {
  loadLocale('en');
  vi.stubGlobal('document', {
    getElementById: () => null,
    querySelector: () => null,
  });
});
afterAll(() => vi.unstubAllGlobals());

// TEC-3426: an edit that ends without cancelNormalSelected left
// formulaCache.rangetosheet set. A later plain edit on another tab then
// switched back to that stale sheet and committed there.

const makeCtx = () => {
  const grid = () => Array.from({ length: 6 }, () => Array(4).fill(null));
  const sheet = (id: string, name: string, order: number) => ({
    id,
    name,
    order,
    status: order === 0 ? 1 : 0,
    data: grid(),
    config: {},
    calcChain: [],
    row: 6,
    column: 4,
  });
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [sheet('s1', 'Sheet1', 0), sheet('s2', 'Sheet2', 1)];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  ctx.visibledatarow = [20, 40, 60, 80, 100, 120];
  ctx.visibledatacolumn = [20, 40, 60, 80];
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

/** A formula edit started on Sheet1 (its origin recorded), as typing `=` does. */
const startFormulaEditOnSheet1 = (ctx: any) => {
  ctx.luckysheetCellUpdate = [0, 0];
  ctx.formulaCache.rangetosheet = 's1';
  ctx.formulaCache.formulaEditorOwner = 'cell';
  ctx.formulaCache.rangestart = true;
  ctx.formulaCache.func_selectedrange = { row: [0, 0], column: [0, 0] };
};

const box = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
  querySelector: () => null,
};
const mouse = { pageX: 30, pageY: 30, stopPropagation: () => {} } as any;

const cellValue = (ctx: any, sheet: number, r: number, c: number) =>
  ctx.luckysheetfile[sheet].data[r][c]?.v;

describe('a freeze-handle click ends the edit and its formula origin', () => {
  for (const [name, handler] of [
    ['column', handleColFreezeHandleMouseDown],
    ['row', handleRowFreezeHandleMouseDown],
  ] as const) {
    it(`${name} handle: a later plain edit on another tab commits on that tab`, () => {
      const ctx = makeCtx();
      startFormulaEditOnSheet1(ctx);

      handler(ctx, {} as any, mouse, box as any, box as any, box as any);
      expect(ctx.luckysheetCellUpdate).toEqual([]);
      expect(ctx.formulaCache.rangetosheet).toBeUndefined();
      // The rest of the edit state goes with it (cancelNormalSelected).
      expect(ctx.formulaCache.formulaEditorOwner).toBeNull();
      expect(ctx.formulaCache.rangestart).toBe(false);
      expect(ctx.formulaCache.func_selectedrange).toBeUndefined();

      changeSheet(ctx, 's2');
      updateCell(ctx, 1, 1, null, 'hello');
      expect(cellValue(ctx, 1, 1, 1)).toBe('hello');
      expect(cellValue(ctx, 0, 1, 1)).toBeUndefined();
      expect(ctx.currentSheetId).toBe('s2');
    });
  }

  it('why the origin must be cleared: a stale one sends a plain edit back to the old tab', () => {
    const ctx = makeCtx();
    startFormulaEditOnSheet1(ctx);
    ctx.luckysheetCellUpdate = []; // an exit that skipped cancelNormalSelected
    changeSheet(ctx, 's2');
    updateCell(ctx, 1, 1, null, 'hello');
    expect(cellValue(ctx, 0, 1, 1)).toBe('hello');
  });
});
