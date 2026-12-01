/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { handleColumnHeaderMouseDown, handleRowHeaderMouseDown } from './mouse';

beforeAll(() => {
  loadLocale('en');
  vi.stubGlobal('window', { scrollX: 0, scrollY: 0 });
  vi.stubGlobal('document', {
    getElementById: () => null,
    querySelector: () => null,
  });
});
afterAll(() => vi.unstubAllGlobals());

// TEC-3426: a right-click on a row number opens the context menu, and the
// button-up lands on the menu, so the header drag never ended and the
// selection grew under the pointer on its way to "Insert 1 rows above".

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
      data: Array.from({ length: 6 }, () => Array(4).fill(null)),
      config: {},
      calcChain: [],
      row: 6,
      column: 4,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.hooks = {};
  ctx.visibledatarow = [20, 40, 60, 80, 100, 120];
  ctx.visibledatacolumn = [20, 40, 60, 80];
  ctx.rowHeaderWidth = 0;
  ctx.columnHeaderHeight = 0;
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

const container = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
  querySelector: () => null,
};
const press = (button: number, pageX: number, pageY: number) =>
  ({
    button,
    pageX,
    pageY,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    stopPropagation: () => {},
    preventDefault: () => {},
  }) as any;

describe('a header click and its drag state', () => {
  it('right-click on a row number selects the row and does not start a header drag', () => {
    const ctx = makeCtx();
    handleRowHeaderMouseDown(
      ctx,
      { freezen: {} } as any,
      press(2, 5, 70),
      container as any,
      null as any,
      null,
    );
    expect(ctx.luckysheet_select_save[0].row).toEqual([3, 3]);
    expect(ctx.luckysheet_rows_selected_status).toBe(false);
  });

  it('left-click on a row number still starts the header drag', () => {
    const ctx = makeCtx();
    handleRowHeaderMouseDown(
      ctx,
      { freezen: {} } as any,
      press(0, 5, 70),
      container as any,
      null as any,
      null,
    );
    expect(ctx.luckysheet_select_save[0].row).toEqual([3, 3]);
    expect(ctx.luckysheet_rows_selected_status).toBe(true);
  });

  it('right-click on a column letter selects the column and does not start a header drag', () => {
    const ctx = makeCtx();
    handleColumnHeaderMouseDown(
      ctx,
      { freezen: {} } as any,
      press(2, 50, 5),
      container as any,
      null as any,
      null,
    );
    expect(ctx.luckysheet_select_save[0].column).toEqual([2, 2]);
    expect(ctx.luckysheet_cols_selected_status).toBe(false);
  });

  it('left-click on a column letter still starts the header drag', () => {
    const ctx = makeCtx();
    handleColumnHeaderMouseDown(
      ctx,
      { freezen: {} } as any,
      press(0, 50, 5),
      container as any,
      null as any,
      null,
    );
    expect(ctx.luckysheet_cols_selected_status).toBe(true);
  });
});
