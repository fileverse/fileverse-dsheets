/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import {
  endHeaderDrag,
  handleColumnHeaderMouseDown,
  handleContextMenu,
  handleRowHeaderMouseDown,
  mouseRender,
} from './mouse';

beforeAll(() => {
  loadLocale('en');
  vi.stubGlobal('window', { scrollX: 0, scrollY: 0 });
  vi.stubGlobal('document', {
    getElementById: () => null,
    querySelector: () => null,
  });
});
afterAll(() => vi.unstubAllGlobals());

// TEC-3426: a right-click (or Ctrl+click on macOS) on a row number opens the
// context menu, and the button-up lands on the menu, so the header drag never
// ended and the selection grew under the pointer on its way to
// "Insert 1 rows above".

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
  ctx.allowEdit = true;
  ctx.visibledatarow = [20, 40, 60, 80, 100, 120];
  ctx.visibledatacolumn = [20, 40, 60, 80];
  ctx.rowHeaderWidth = 0;
  ctx.columnHeaderHeight = 0;
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  ctx.getRefs = () => ({ globalCache: { freezen: {} } });
  return ctx;
};

const container: any = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
  querySelector: () => null,
};
const event = (button: number, pageX: number, pageY: number, extra = {}) =>
  ({
    button,
    pageX,
    pageY,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    stopPropagation: () => {},
    preventDefault: () => {},
    ...extra,
  }) as any;
const globalCache: any = { freezen: {} };
const settings: any = { cellContextMenu: ['insert-row'] };
const rowDown = (ctx: any, e: any) =>
  handleRowHeaderMouseDown(ctx, globalCache, e, container, null as any, null);
const colDown = (ctx: any, e: any) =>
  handleColumnHeaderMouseDown(
    ctx,
    globalCache,
    e,
    container,
    null as any,
    null,
  );
const move = (ctx: any, pageX: number, pageY: number) =>
  mouseRender(
    ctx,
    globalCache,
    event(0, pageX, pageY),
    null as any,
    null as any,
    null as any,
    container,
  );

describe('after a right-click on a header, moving to the menu keeps the selection', () => {
  it('without ending the drag, the pointer still extends it (the bug)', () => {
    const ctx = makeCtx();
    rowDown(ctx, event(2, 5, 70));
    expect(ctx.luckysheet_select_save[0].row).toEqual([3, 3]);
    move(ctx, 5, 110);
    expect(ctx.luckysheet_select_save[0].row).not.toEqual([3, 3]);
  });

  it('row header: the context menu ends the drag', () => {
    const ctx = makeCtx();
    rowDown(ctx, event(2, 5, 70));
    handleContextMenu(
      ctx,
      settings,
      event(2, 5, 70),
      container,
      container,
      'rowHeader',
    );
    move(ctx, 5, 110);
    move(ctx, 5, 30);
    expect(ctx.luckysheet_select_save[0].row).toEqual([3, 3]);
  });

  it('Ctrl+click on macOS (button 0) is ended by the same menu event, not by the button', () => {
    const ctx = makeCtx();
    rowDown(ctx, event(0, 5, 70, { ctrlKey: true }));
    expect(ctx.luckysheet_rows_selected_status).toBe(true);
    handleContextMenu(
      ctx,
      settings,
      event(0, 5, 70, { ctrlKey: true }),
      container,
      container,
      'rowHeader',
    );
    expect(ctx.luckysheet_rows_selected_status).toBe(false);
    expect(ctx.luckysheet_select_status).toBe(false);
  });

  it('column header: ending the drag keeps the selection on the column', () => {
    const ctx = makeCtx();
    colDown(ctx, event(2, 50, 5));
    expect(ctx.luckysheet_select_save[0].column).toEqual([2, 2]);
    endHeaderDrag(ctx);
    move(ctx, 70, 5);
    expect(ctx.luckysheet_select_save[0].column).toEqual([2, 2]);
  });

  it('ends the header range-pick drag of a formula edit too', () => {
    const ctx = makeCtx();
    ctx.formulaCache.rangedrag_row_start = true;
    ctx.formulaCache.rangedrag_column_start = true;
    ctx.luckysheet_select_status = true;
    endHeaderDrag(ctx);
    expect(ctx.formulaCache.rangedrag_row_start).toBe(false);
    expect(ctx.formulaCache.rangedrag_column_start).toBe(false);
    expect(ctx.luckysheet_select_status).toBe(false);
  });

  it('a left-click on a header still drags a selection', () => {
    const ctx = makeCtx();
    rowDown(ctx, event(0, 5, 70));
    move(ctx, 5, 110);
    expect(ctx.luckysheet_select_save[0].row[1]).toBeGreaterThan(3);
  });

  it('a right-click on a cell does not end a drag', () => {
    const ctx = makeCtx();
    ctx.luckysheet_select_status = true;
    handleContextMenu(
      ctx,
      settings,
      event(2, 30, 30),
      container,
      container,
      'cell',
    );
    expect(ctx.luckysheet_select_status).toBe(true);
  });
});
