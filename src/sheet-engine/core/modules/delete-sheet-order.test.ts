/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { deleteSheet } from './sheet';

beforeAll(() => loadLocale('en'));

// TEC-3426: deleteSheet lowered the deleted sheet's own order while it was
// still comparing the other sheets against it, so after some moves two tabs
// ended with the same order and swapped in the tab bar.

const makeCtx = (tabs: Array<[string, number]>) => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = tabs.map(([id, order]) => ({
    id,
    name: id,
    order,
    status: 0,
    data: [[null]],
    config: {},
    calcChain: [],
    row: 1,
    column: 1,
  }));
  ctx.currentSheetId = tabs[0][0];
  ctx.hooks = {};
  return ctx;
};

const orders = (ctx: any) =>
  Object.fromEntries(ctx.luckysheetfile.map((s: any) => [s.id, s.order]));

describe('deleteSheet keeps the other tabs in order, one step apart', () => {
  it('tabs in list order: later tabs move up by one', () => {
    const ctx = makeCtx([
      ['a', 0],
      ['b', 1],
      ['c', 2],
      ['d', 3],
    ]);
    deleteSheet(ctx, 'b');
    expect(orders(ctx)).toEqual({ a: 0, c: 1, d: 2 });
  });

  it('tabs moved so the list order differs from the tab order: no two share an order', () => {
    // Tab bar: b, a, c. The list holds a first.
    const ctx = makeCtx([
      ['a', 1],
      ['b', 0],
      ['c', 2],
    ]);
    deleteSheet(ctx, 'a');
    expect(orders(ctx)).toEqual({ b: 0, c: 1 });
  });

  it('deleting the first tab of a moved list keeps the rest in tab-bar order', () => {
    const ctx = makeCtx([
      ['c', 2],
      ['a', 0],
      ['b', 1],
      ['d', 3],
    ]);
    deleteSheet(ctx, 'a');
    expect(orders(ctx)).toEqual({ b: 0, c: 1, d: 2 });
  });
});
