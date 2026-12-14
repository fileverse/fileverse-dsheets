/* eslint-disable @typescript-eslint/no-explicit-any */
import { writeFileSync } from 'fs';
import { join } from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Context } from '../../sheet-engine/core/context';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import { mergeCells } from '../../sheet-engine/core/modules/merge';
import {
  deleteRowCol,
  hideSelected,
  insertRowCol,
} from '../../sheet-engine/core/modules/rowcol';
import { deleteSelectedCellText } from '../../sheet-engine/core/modules/selection';
import { sortSelection } from '../../sheet-engine/core/modules/sort';
import {
  handleBold,
  handleBorder,
  handleFreeze,
} from '../../sheet-engine/core/modules/toolbar';
import { setRowHeight } from '../../sheet-engine/core/api/rowcol';
import {
  loadEngineLocale,
  makeEngineContext,
  runRecipe,
} from './engine-harness';

const stubInput = { innerText: '' } as any;

const filled = () => {
  let { ctx } = runRecipe(makeEngineContext(), (d) => {
    for (let r = 0; r < 4; r += 1)
      for (let c = 0; c < 2; c += 1) updateCell(d, r, c, null, `${4 - r}`);
  });
  ctx = runRecipe(ctx, (d) => updateCell(d, 5, 0, null, '=SUM(A1:A4)')).ctx;
  return ctx;
};

const select = (
  d: Context,
  row: [number, number],
  column: [number, number],
) => {
  d.luckysheet_select_save = [
    { row, column, row_focus: row[0], column_focus: column[0] } as any,
  ];
};

const actions: Record<string, (d: Context) => void> = {
  'type-value': (d) => updateCell(d, 1, 2, null, 'typed'),
  'type-formula': (d) => updateCell(d, 6, 0, null, '=A1+B1'),
  'bold-range': (d) => {
    select(d, [0, 1], [0, 1]);
    handleBold(d, stubInput);
  },
  'border-all': (d) => {
    select(d, [0, 1], [0, 1]);
    handleBorder(d, 'border-all');
  },
  'clear-text': (d) => {
    select(d, [0, 0], [0, 1]);
    deleteSelectedCellText(d);
  },
  'insert-row': (d) =>
    insertRowCol(d, {
      type: 'row',
      index: 1,
      count: 1,
      direction: 'rightbottom',
      id: 's1',
    } as any),
  'delete-row': (d) =>
    deleteRowCol(d, { type: 'row', start: 1, end: 1, id: 's1' } as any),
  'sort-asc': (d) => {
    select(d, [0, 3], [0, 1]);
    sortSelection(d, true, 0);
  },
  merge: (d) =>
    mergeCells(d, 's1', [{ row: [0, 1], column: [0, 1] }] as any, 'merge-all'),
  'hide-row': (d) => {
    select(d, [2, 2], [0, 4]);
    hideSelected(d, 'row');
  },
  'row-height': (d) => setRowHeight(d, { 1: 40 }),
  'freeze-row': (d) => {
    select(d, [1, 1], [0, 0]);
    handleFreeze(d, 'freeze-row');
  },
};

describe('patch capture', () => {
  beforeAll(loadEngineLocale);
  it.each(Object.keys(actions))('%s produces patches', (name) => {
    const { patches } = runRecipe(filled(), actions[name]);
    const summary = patches.map(
      (p) => `${p.op} ${p.path.slice(0, 5).join('.')}`,
    );
    if (process.env.CAPTURE)
      writeFileSync(
        join(__dirname, 'fixtures', `${name}.json`),
        JSON.stringify(patches, null, 1),
      );
    console.log(
      `${name}: ${patches.length} patches\n  ${[...new Set(summary)].slice(0, 12).join('\n  ')}`,
    );
    expect(patches.length).toBeGreaterThan(0);
  });
});
