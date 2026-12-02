/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { getDropdownOptions } from '../modules/dataVerification';
import { getcellrange } from '../modules/formula';
import {
  getSheetsRequiredDense,
  invalidateSheetsRequiredDenseCache,
  syncAndDemoteInactiveFlowdata,
} from './sheet-flowdata-lifecycle';

beforeAll(() => loadLocale('en'));

// TEC-3426: a dropdown whose list lives on another tab showed no options and
// rejected every value, because switching to the tab holding the dropdown
// demoted the tab holding its list to sparse celldata.

const fruit = (v: string) => ({ v, m: v, ct: { fa: 'General', t: 'g' } });

const makeCtx = (source = 'Lists!A1:A3') => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const lists = Array.from({ length: 4 }, () => Array(2).fill(null));
  ['apple', 'pear', 'plum'].forEach((v, r) => {
    lists[r][0] = fruit(v);
  });
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Orders',
      order: 0,
      status: 1,
      data: Array.from({ length: 4 }, () => Array(2).fill(null)),
      config: {},
      calcChain: [],
      row: 4,
      column: 2,
      dataVerification: {
        '0_0': { type: 'dropdown', value1: source, value2: '' },
      },
    },
    {
      id: 's2',
      name: 'Lists',
      order: 1,
      status: 0,
      data: lists,
      config: {},
      calcChain: [],
      row: 4,
      column: 2,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.hooks = {};
  invalidateSheetsRequiredDenseCache();
  return ctx;
};

describe('a tab holding a dropdown list stays loaded while the dropdown shows', () => {
  it('the tab named in a dropdown source is required dense', () => {
    const ctx = makeCtx();
    expect([...getSheetsRequiredDense(ctx, 's1')].sort()).toEqual(['s1', 's2']);
  });

  it('a quoted sheet name in the source counts', () => {
    const ctx = makeCtx("'Lists'!A1:A3");
    expect(getSheetsRequiredDense(ctx, 's1').has('s2')).toBe(true);
  });

  it('a literal list or a range on the same tab needs no other tab', () => {
    for (const source of ['a,b,c', 'A1:A3']) {
      const ctx = makeCtx(source);
      expect([...getSheetsRequiredDense(ctx, 's1')]).toEqual(['s1']);
    }
  });

  it('changing the source to another tab changes the required set', () => {
    const ctx = makeCtx();
    expect(getSheetsRequiredDense(ctx, 's1').has('s2')).toBe(true);
    ctx.luckysheetfile[0].dataVerification['0_0'].value1 = 'a,b,c';
    expect(getSheetsRequiredDense(ctx, 's1').has('s2')).toBe(false);
  });

  it('after the switch to the dropdown tab, the options still come from the list tab', () => {
    const ctx = makeCtx();
    // The user was on Lists, then switches to Orders, which was demoted.
    ctx.luckysheetfile[0].celldata = [];
    delete ctx.luckysheetfile[0].data;
    ctx.luckysheetfile[1].status = 1;
    ctx.luckysheetfile[0].status = 0;
    ctx.currentSheetId = 's1';
    syncAndDemoteInactiveFlowdata(ctx, 's1', 's2');
    expect(ctx.luckysheetfile[1].data).toBeDefined();
    expect([...getDropdownOptions(ctx, 'Lists!A1:A3').set].sort()).toEqual([
      'apple',
      'pear',
      'plum',
    ]);
  });

  it('a source tab already demoted still gives its options, without hydrating it', () => {
    const ctx = makeCtx();
    // The range was resolved while the tab was loaded, so its position is
    // cached and resolving it again does not hydrate the tab.
    getcellrange(ctx, 'Lists!A1:A3');
    const lists = ctx.luckysheetfile[1];
    lists.celldata = lists.data.flatMap((row: any[], r: number) =>
      row.flatMap((v, c) => (v ? [{ r, c, v }] : [])),
    );
    delete lists.data;
    expect([...getDropdownOptions(ctx, 'Lists!A1:A3').set].sort()).toEqual([
      'apple',
      'pear',
      'plum',
    ]);
    expect(lists.data).toBeUndefined();
  });

  it('options from a demoted source follow a change to its celldata', () => {
    const ctx = makeCtx();
    getcellrange(ctx, 'Lists!A1:A3');
    const lists = ctx.luckysheetfile[1];
    lists.celldata = [{ r: 0, c: 0, v: fruit('kiwi') }];
    delete lists.data;
    expect([...getDropdownOptions(ctx, 'Lists!A1:A3').set]).toEqual(['kiwi']);
    lists.celldata = [{ r: 0, c: 0, v: fruit('fig') }];
    expect([...getDropdownOptions(ctx, 'Lists!A1:A3').set]).toEqual(['fig']);
  });

  it('a dropdown applied to many cells finds its source tab', () => {
    const ctx = makeCtx();
    const verification: Record<string, any> = {};
    for (let i = 0; i < 20000; i += 1) {
      verification[`${i}_0`] = {
        type: 'dropdown',
        value1: i % 2 ? 'Lists!A1:A3' : 'a,b,c',
        value2: '',
      };
    }
    ctx.luckysheetfile[0].dataVerification = verification;
    expect([...getSheetsRequiredDense(ctx, 's1')].sort()).toEqual(['s1', 's2']);
  });
});
