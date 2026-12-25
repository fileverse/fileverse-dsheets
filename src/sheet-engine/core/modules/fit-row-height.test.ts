/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import {
  handleOverlayMouseUp,
  handleRowSizeHandleDoubleClick,
  handleRowSizeHandleMouseDown,
} from '../events/mouse';
import { fitRowsToContent, getFitRowHeight } from './fit-row-height';
import { recalcAutoRowHeightForRow } from './cell';
import { deleteSelectedCellText } from './selection';

beforeAll(() => {
  loadLocale('en');
  vi.stubGlobal('window', {
    scrollX: 0,
    scrollY: 0,
    getSelection: () => null,
  });
  vi.stubGlobal('document', {
    getElementById: () => null,
    querySelector: () => null,
  });
});
afterAll(() => vi.unstubAllGlobals());

// 7px per character at 10pt, scaled by the font size in the canvas font.
const canvas = () => {
  const c: any = {
    font: '10pt Arial',
    textBaseline: 'alphabetic',
    textAlign: 'start',
    measureText: (t: string) => {
      const scale = Number(/(\d+)pt/.exec(c.font)?.[1] ?? 10) / 10;
      // Courier is wider than the fallback fonts.
      const charWidth = c.font.includes('Courier') ? 10 : 7;
      return {
        width: t.length * charWidth * scale,
        actualBoundingBoxAscent: 10 * scale,
        actualBoundingBoxDescent: 3 * scale,
      };
    },
  };
  return c as CanvasRenderingContext2D;
};

const LONG = 'the quick brown fox jumps over the lazy dog and keeps running';

const makeCtx = (rows: any[][] = []) => {
  const data = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 4 }, (__, c) => rows[r]?.[c] ?? null),
  );
  const draw = canvas();
  const refs = {
    globalCache: { freezen: {}, undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: { getContext: () => draw } },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any;
  const ctx: any = defaultContext(refs);
  const config = {};
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config,
      calcChain: [],
      row: 6,
      column: 4,
    },
  ];
  ctx.config = config;
  ctx.currentSheetId = 's1';
  ctx.hooks = {};
  ctx.allowEdit = true;
  ctx.visibledatarow = [20, 40, 60, 80, 100, 120];
  ctx.visibledatacolumn = [74, 148, 222, 296];
  ctx.rowHeaderWidth = 0;
  ctx.columnHeaderHeight = 0;
  ctx.getRefs = () => refs;
  return ctx;
};

const wrapped = (v: string) => ({ v, m: v, tb: '2' });
const plain = (v: string, extra = {}) => ({ v, m: v, ...extra });

describe('getFitRowHeight', () => {
  const height = (ctx: any, r = 0) => getFitRowHeight(ctx, r, canvas());

  it('gives an empty row the default height', () => {
    expect(height(makeCtx())).toBe(19);
  });

  it('gives a single line of default-size text the default height', () => {
    expect(height(makeCtx([[plain(LONG)]]))).toBe(19);
  });

  it('makes a row with wrapped text tall enough for all its lines', () => {
    expect(height(makeCtx([[wrapped(LONG)]]))).toBeGreaterThan(60);
  });

  it('needs less height in a wider column', () => {
    const narrow = makeCtx([[wrapped(LONG)]]);
    const wide = makeCtx([[wrapped(LONG)]]);
    wide.config.columnlen = { 0: 300 };
    expect(height(wide)).toBeLessThan(height(narrow));
  });

  it('counts the line breaks of a rich text cell', () => {
    const cell = { ct: { t: 'inlineStr', s: [{ v: 'a\nb\nc\nd' }] } };
    expect(height(makeCtx([[cell]]))).toBeGreaterThan(50);
  });

  it('grows for a large font that is not wrapped', () => {
    expect(height(makeCtx([[plain('big', { fs: 36 })]]))).toBeGreaterThan(40);
  });

  it('takes the tallest cell of the row', () => {
    const one = makeCtx([[wrapped(LONG)]]);
    const two = makeCtx([[wrapped('short'), wrapped(LONG)]]);
    expect(height(two)).toBe(height(one));
  });

  it('ignores merged cells', () => {
    const merged = { ...wrapped(LONG), mc: { r: 0, c: 0, rs: 1, cs: 2 } };
    expect(height(makeCtx([[merged]]))).toBe(19);
  });

  it('gives the same height at another zoom', () => {
    const zoomed = makeCtx([[wrapped(LONG)]]);
    zoomed.zoomRatio = 2;
    expect(
      Math.abs(height(zoomed) - height(makeCtx([[wrapped(LONG)]]))),
    ).toBeLessThanOrEqual(3);
  });

  it("measures with the cell's own font", () => {
    const courier = { ...wrapped(LONG), ff: 'Courier New' };
    expect(height(makeCtx([[courier]]))).toBeGreaterThan(
      height(makeCtx([[wrapped(LONG)]])),
    );
  });

  it('wraps imported text, which stores the wrap mode as a number', () => {
    const imported = { ...wrapped(LONG), tb: 2 };
    expect(height(makeCtx([[imported]]))).toBe(
      height(makeCtx([[wrapped(LONG)]])),
    );
  });

  it('has no upper limit, like automatic row height', () => {
    expect(height(makeCtx([[wrapped(LONG.repeat(40))]]))).toBeGreaterThan(545);
  });
});

describe('automatic row height after an edit', () => {
  const recalc = (ctx: any) => {
    recalcAutoRowHeightForRow(ctx, 0, ctx.luckysheetfile[0].data, canvas());
    return ctx.config.rowlen[0];
  };
  const fitted = (ctx: any) => getFitRowHeight(ctx, 0, canvas());

  it('counts a large font next to the edited wrapped cell', () => {
    const ctx = makeCtx([[wrapped('a'), plain('Title', { fs: 36 })]]);
    expect(recalc(ctx)).toBe(fitted(ctx));
    expect(recalc(ctx)).toBeGreaterThan(40);
  });

  it("measures with the cell's own font", () => {
    const ctx = makeCtx([[{ ...wrapped(LONG), ff: 'Courier New' }]]);
    expect(recalc(ctx)).toBe(fitted(ctx));
  });

  it('gives the same height at another zoom', () => {
    const ctx = makeCtx([[wrapped(LONG)]]);
    ctx.zoomRatio = 2;
    expect(recalc(ctx)).toBe(fitted(ctx));
  });

  it('still counts merged wrapped cells', () => {
    const merged = { ...wrapped(LONG), mc: { r: 0, c: 0, rs: 1, cs: 2 } };
    expect(recalc(makeCtx([[merged]]))).toBeGreaterThan(60);
  });

  it('shrinks the row after imported wrapped text is deleted', () => {
    const ctx = makeCtx([[{ ...wrapped(LONG), tb: 2 }]]);
    ctx.config.rowlen = { 0: 200 };
    ctx.luckysheet_select_save = [{ row: [0, 0], column: [0, 0] }];
    deleteSelectedCellText(ctx);
    expect(ctx.config.rowlen[0]).toBeUndefined();
  });
});

describe('fitRowsToContent', () => {
  it('sets the fitted height and makes the row automatic again', () => {
    const ctx = makeCtx([[wrapped(LONG)]]);
    ctx.config.rowlen = { 0: 200 };
    ctx.config.customHeight = { 0: 1 };
    fitRowsToContent(ctx, [0]);
    expect(ctx.config.rowlen[0]).toBeGreaterThan(60);
    expect(ctx.config.rowlen[0]).toBeLessThan(200);
    expect(ctx.config.customHeight[0]).toBeUndefined();
    expect(ctx.luckysheetfile[0].config.rowlen).toEqual(ctx.config.rowlen);
  });

  it('shrinks a tall empty row back to the default', () => {
    const ctx = makeCtx();
    ctx.config.rowlen = { 2: 90 };
    fitRowsToContent(ctx, [2]);
    expect(ctx.config.rowlen[2]).toBeUndefined();
    expect(ctx.visibledatarow[2] - ctx.visibledatarow[1]).toBe(20);
  });

  it('leaves hidden rows alone', () => {
    const ctx = makeCtx();
    ctx.config.rowlen = { 1: 90 };
    ctx.config.rowhidden = { 1: 0 };
    fitRowsToContent(ctx, [1]);
    expect(ctx.config.rowlen[1]).toBe(90);
  });
});

// Row 0 covers y 0-20 and row 1 covers 20-40.
const container: any = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
  querySelector: () => null,
};
const at = (pageY: number) =>
  ({ pageX: 0, pageY, stopPropagation: () => {} }) as any;

const rowSelection = (start: number, end: number) => [
  { row: [start, end], column: [0, 3], row_select: true },
];

describe('double-click on a row resize border', () => {
  const tall = () => {
    const ctx = makeCtx();
    ctx.config.rowlen = { 0: 90, 1: 90, 2: 90 };
    return ctx;
  };
  const dblclick = (ctx: any, pageY: number) =>
    handleRowSizeHandleDoubleClick(
      ctx,
      ctx.getRefs().globalCache,
      at(pageY),
      container,
    );

  it('fits only that row when it is not selected', () => {
    const ctx = tall();
    ctx.visibledatarow = [90, 180, 270, 290, 310, 330];
    ctx.luckysheet_select_save = rowSelection(1, 2);
    dblclick(ctx, 89);
    expect(ctx.config.rowlen).toEqual({ 1: 90, 2: 90 });
  });

  it('fits every selected row when that row is selected', () => {
    const ctx = tall();
    ctx.visibledatarow = [90, 180, 270, 290, 310, 330];
    ctx.luckysheet_select_save = rowSelection(0, 2);
    dblclick(ctx, 89);
    expect(ctx.config.rowlen).toEqual({});
  });

  it('does nothing on a read-only sheet', () => {
    const ctx = tall();
    ctx.isFlvReadOnly = true;
    dblclick(ctx, 19);
    expect(ctx.config.rowlen).toEqual({ 0: 90, 1: 90, 2: 90 });
  });
});

describe('releasing a row resize border', () => {
  // The row header starts below the column header, and its offset does not
  // exactly equal columnHeaderHeight in a real page.
  const rowHeader: any = {
    getBoundingClientRect: () => ({ left: 0, top: 17, width: 40, height: 500 }),
  };
  const pressAndRelease = (pressY: number, releaseY: number) => {
    const ctx = makeCtx();
    ctx.columnHeaderHeight = 20;
    ctx.luckysheet_select_save = [];
    const { globalCache } = ctx.getRefs();
    handleRowSizeHandleMouseDown(
      ctx,
      globalCache,
      at(pressY),
      rowHeader,
      container,
      container,
    );
    handleOverlayMouseUp(
      ctx,
      globalCache,
      {} as any,
      at(releaseY),
      { scrollLeft: 0, scrollTop: 0 } as any,
      { scrollLeft: 0, scrollTop: 0 } as any,
      container,
      null,
      null,
    );
    return ctx;
  };

  it('changes nothing when the pointer did not move', () => {
    const ctx = pressAndRelease(36, 36);
    expect(ctx.config.rowlen?.[0]).toBeUndefined();
    expect(ctx.config.customHeight?.[0]).toBeUndefined();
    expect(ctx.luckysheet_rows_change_size).toBe(false);
  });

  it('still resizes after a drag', () => {
    const ctx = pressAndRelease(36, 76);
    expect(ctx.config.rowlen[0]).toBeGreaterThan(50);
    expect(ctx.config.customHeight[0]).toBe(1);
  });
});
