/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  loadEngineLocale,
  makeEngineContext,
  produceRecipe,
} from '../../../sheet-binding/testing/engine-harness';
import type { Context } from '../context';
import { updateCell } from './cell';
import { sortSelection } from './sort';

beforeAll(loadEngineLocale);

const run = (ctx: Context, recipe: (draft: Context) => void) =>
  produceRecipe(ctx, recipe)[0];

const shown = (ctx: Context, r: number, c: number) => {
  const cell = ctx.luckysheetfile[0].data![r][c];
  return `${cell?.f} -> ${cell?.v}`;
};

describe('a sort on a sheet with no store', () => {
  it('leaves formulas outside the sorted cells as written, and moves the ones inside with their rows', () => {
    let ctx = makeEngineContext([{ id: 's1', rows: 8, cols: 4 }]);
    const type = (r: number, c: number, text: string) => {
      ctx = run(ctx, (d) => updateCell(d, r, c, null, text));
    };
    [5, 3, 1, 4, 2].forEach((v, r) => {
      type(r, 0, `${v}`);
      type(r, 1, `=A${r + 1}*10`);
    });
    type(5, 0, '=SUM(A1:A5)');
    type(0, 2, '=A3');
    const saved: Array<{ key?: string; value: any }> = [];
    ctx = {
      ...ctx,
      hooks: {
        // Copied now: the values are drafts, dead after the recipe.
        updateCellYdoc: (changes: typeof saved) =>
          saved.push(...JSON.parse(JSON.stringify(changes))),
      },
    } as unknown as Context;

    ctx = run(ctx, (d) => {
      d.luckysheet_select_save = [
        { row: [0, 4], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
      ];
      sortSelection(d, true, 0);
    });

    expect(shown(ctx, 0, 2)).toBe('=A3 -> 3');
    expect(shown(ctx, 5, 0)).toBe('=SUM(A1:A5) -> 15');
    expect(shown(ctx, 0, 1)).toBe('=A1*10 -> 10');
    expect(shown(ctx, 4, 1)).toBe('=A5*10 -> 50');
    // v1 saves cell by cell: the new result of the outside formula goes too.
    expect(saved.filter((c) => c.key === '0_2').at(-1)?.value.v.v).toBe(3);
  });
});
