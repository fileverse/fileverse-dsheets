/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { handleFormulaStringPaste } from '../paste/paste-internals';
import { dropCellCache, updateDropCell } from './dropCell';

// Fill and paste write a formula's result themselves, not through setCellValue.

beforeAll(async () => {
  await loadLocale('en');
});

const eth = () => ({
  v: 6,
  m: '6.00 ETH',
  ct: { fa: 'General', t: 'n' },
});

function setup() {
  const data: any[][] = Array.from({ length: 5 }, () => Array(3).fill(null));
  data[0][0] = eth();
  data[1][0] = eth();
  const ctx = defaultContext({
    globalCache: { undoList: [], redoList: [] } as any,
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
      data,
      config: {},
      calcChain: [],
    },
  ] as any;
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config as any;
  ctx.hooks = {};
  return { ctx, data };
}

describe('a crypto formula result written by fill or paste', () => {
  it('is a number that shows the unit after a fill down', () => {
    const { ctx, data } = setup();
    data[0][1] = { v: 12, m: '12.00 ETH', f: '=A1*2' };
    dropCellCache.copyRange = { row: [0, 0], column: [1, 1] };
    dropCellCache.applyRange = { row: [1, 1], column: [1, 1] };
    dropCellCache.direction = 'down';
    dropCellCache.applyType = '1';
    updateDropCell(ctx);
    expect(data[1][1]).toMatchObject({ v: 12, m: '12.00 ETH', f: '=A2*2' });
  });

  it('is a number that shows the unit after pasting a formula', () => {
    const { ctx, data } = setup();
    ctx.luckysheet_select_save = [{ row: [2, 2], column: [1, 1] }] as any;
    handleFormulaStringPaste(ctx, '=A1*2');
    expect(data[2][1]).toMatchObject({ v: 12, m: '12.00 ETH' });
  });
});
