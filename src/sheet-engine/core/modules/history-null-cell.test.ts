/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPatches, enablePatches, produceWithPatches } from 'immer';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from './cell';
import { deleteRowCol, insertRowCol } from './rowcol';
import {
  dropOutOfRangeCellPatches,
  ensureCellsForDataPatches,
  fitHistoryPatches,
} from './history-calc-chain';

enablePatches();

const produceP = produceWithPatches as unknown as (
  base: any,
  recipe: (d: any) => void,
) => [any, any[], any[]];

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
      data: Array.from({ length: 4 }, () => Array(4).fill(null)),
      config: {},
      calcChain: [],
      row: 4,
      column: 4,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.hooks = {};
  return ctx;
};

beforeAll(() => loadLocale('en'));

const withCell = () => {
  const base = makeCtx();
  base.luckysheetfile[0].data[0][0] = {
    v: 1,
    m: '1',
    ct: { fa: 'General', t: 'n' },
  };
  return base;
};

/** Applies history the way the Workbook does: fill missing cells in a draft, then apply the patches. */
const replay = (ctx: any, patches: any[]) => {
  const [prepared] = produceP(ctx, (d: any) => {
    ensureCellsForDataPatches(d, patches);
  });
  return applyPatches(prepared, patches) as any;
};

const cellOf = (ctx: any) => ctx.luckysheetfile[0].data[0][0];

describe('undo and redo after a collaborator cleared the cell', () => {
  it('without the preparation, undo throws on the null cell', () => {
    const base = withCell();
    const [afterLocal, , inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const [afterRemote] = produceP(afterLocal, (d: any) => {
      d.luckysheetfile[0].data[0][0] = null;
    });
    expect(() => applyPatches(afterRemote, inverse)).toThrow();
  });

  it('undo restores the value the edit replaced', () => {
    const base = withCell();
    const [afterLocal, , inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const [afterRemote] = produceP(afterLocal, (d: any) => {
      d.luckysheetfile[0].data[0][0] = null;
    });
    const undone = replay(afterRemote, inverse);
    expect(cellOf(undone)).toMatchObject({
      v: 1,
      m: '1',
      ct: { fa: 'General', t: 'n' },
    });
  });

  it('redo writes the edited value after a collaborator cleared the cell', () => {
    const base = withCell();
    const [afterLocal, patches, inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const undone = applyPatches(afterLocal, inverse) as any;
    const [afterRemote] = produceP(undone, (d: any) => {
      d.luckysheetfile[0].data[0][0] = null;
    });
    const redone = replay(afterRemote, patches);
    expect(cellOf(redone)).toMatchObject({ v: 2, m: '2' });
  });

  it('a property inside a missing object (ct) is made too', () => {
    const base = withCell();
    const patches: any[] = [
      {
        op: 'replace',
        path: ['luckysheetfile', 0, 'data', 0, 0, 'ct', 'fa'],
        value: '0.00',
      },
    ];
    const [cleared] = produceP(base, (d: any) => {
      d.luckysheetfile[0].data[0][0] = { v: 1 };
    });
    expect(cellOf(replay(cleared, patches)).ct).toEqual({ fa: '0.00' });
  });

  it('changes nothing when the cell exists, and skips a patch whose row is gone', () => {
    const base = withCell();
    const [, , inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const [same] = produceP(base, (d: any) => {
      ensureCellsForDataPatches(d, inverse);
    });
    expect(same).toBe(base);
    const gone: any[] = [
      {
        op: 'replace',
        path: ['luckysheetfile', 0, 'data', 9, 0, 'v'],
        value: 1,
      },
    ];
    const [after] = produceP(base, (d: any) => {
      ensureCellsForDataPatches(d, gone);
    });
    expect(after).toBe(base);
  });

  describe('dropOutOfRangeCellPatches', () => {
    const patchAt = (r: number, c: number, op = 'replace') => ({
      op,
      path: ['luckysheetfile', 0, 'data', r, c, 'v'],
      value: 1,
    });

    it('drops a patch whose row is gone, so applying the rest does not throw', () => {
      const base = withCell();
      const [shrunk] = produceP(base, (d: any) => {
        d.luckysheetfile[0].data.length = 2;
      });
      const patches: any[] = [patchAt(3, 0), patchAt(0, 0)];
      expect(() => applyPatches(shrunk, patches)).toThrow();
      const kept = dropOutOfRangeCellPatches(shrunk, patches);
      expect(kept).toEqual([patchAt(0, 0)]);
      expect(() => applyPatches(shrunk, kept)).not.toThrow();
    });

    it('drops a patch whose column is gone, so no ragged row is made', () => {
      const base = withCell();
      const [narrow] = produceP(base, (d: any) => {
        d.luckysheetfile[0].data.forEach((row: any[]) => {
          row.length = 2;
        });
      });
      const kept = dropOutOfRangeCellPatches(narrow, [
        patchAt(0, 3),
        patchAt(0, 1),
      ] as any);
      expect(kept).toEqual([patchAt(0, 1)]);
      const [prepared] = produceP(narrow, (d: any) => {
        ensureCellsForDataPatches(d, kept);
      });
      const after = applyPatches(prepared, kept) as any;
      expect(after.luckysheetfile[0].data[0]).toHaveLength(2);
    });

    it('keeps in-range, whole-row, add-at-end and other-sheet patches', () => {
      const base = withCell();
      const patches: any[] = [
        patchAt(3, 3),
        { op: 'add', path: ['luckysheetfile', 0, 'data', 0, 4], value: null },
        { op: 'replace', path: ['luckysheetfile', 0, 'data', 9], value: [] },
        { op: 'replace', path: ['luckysheetfile', 0, 'config', 'x'], value: 1 },
        {
          op: 'replace',
          path: ['luckysheetfile', 5, 'data', 9, 9, 'v'],
          value: 1,
        },
      ];
      expect(dropOutOfRangeCellPatches(base, patches)).toEqual(patches);
    });
  });

  // The Workbook's order: hydrate (no-op here), fit, apply.
  describe('fitHistoryPatches on a grid a collaborator narrowed', () => {
    const narrowed = (width: number) =>
      produceP(withCell(), (d: any) => {
        d.luckysheetfile[0].data.forEach((row: any[]) => {
          row.length = width;
        });
      })[0];
    const run = (ctx: any, patches: any[]) => {
      const fitted = fitHistoryPatches(ctx, patches);
      return applyPatches(fitted.ctx, fitted.patches) as any;
    };
    const grid = (ctx: any) => ctx.luckysheetfile[0].data;

    it('a property of a column past the end grows no row', () => {
      const after = run(narrowed(2), [
        {
          op: 'replace',
          path: ['luckysheetfile', 0, 'data', 0, 3, 'v'],
          value: 1,
        },
      ]);
      expect(grid(after)[0]).toHaveLength(2);
    });

    it('a property added exactly at the end of a row is dropped, not thrown', () => {
      const patches: any[] = [
        {
          op: 'add',
          path: ['luckysheetfile', 0, 'data', 0, 2, 'bg'],
          value: '#fff',
        },
      ];
      const ctx = narrowed(2);
      expect(() => run(ctx, patches)).not.toThrow();
      expect(grid(run(ctx, patches))[0]).toHaveLength(2);
    });
  });

  describe('fitHistoryPatches keeps every patch of an unchanged grid', () => {
    const filled = () => {
      const base = makeCtx();
      base.luckysheetfile[0].data = Array.from({ length: 3 }, (_v, r) =>
        Array.from({ length: 4 }, (_w, c) => ({ v: `${r}${c}` })),
      );
      base.config = base.luckysheetfile[0].config;
      return base;
    };
    const sheetPatches = (list: any[]) =>
      list.filter(
        (p) => p.path[0] === 'luckysheetfile' && p.path[2] === 'data',
      );
    const grid = (ctx: any) => ctx.luckysheetfile[0].data;

    const edits = {
      'a two-column delete': (d: any) =>
        deleteRowCol(d, { type: 'column', start: 1, end: 2, id: 's1' }),
      'a two-column insert': (d: any) =>
        insertRowCol(d, {
          type: 'column',
          index: 1,
          count: 2,
          direction: 'lefttop',
          id: 's1',
        }),
      'a two-row delete': (d: any) =>
        deleteRowCol(d, { type: 'row', start: 0, end: 1, id: 's1' }),
    };

    for (const [name, edit] of Object.entries(edits)) {
      it(`undo and redo of ${name}`, () => {
        const base = filled();
        const [after, patches, inverse] = produceP(filled(), edit);
        for (const [from, list] of [
          [after, sheetPatches(inverse)],
          [base, sheetPatches(patches)],
        ] as const) {
          const fitted = fitHistoryPatches(from, list);
          expect(fitted.patches).toEqual(list);
          expect(grid(applyPatches(fitted.ctx, fitted.patches))).toEqual(
            grid(applyPatches(from, list)),
          );
        }
      });
    }
  });

  // Delete, undo, a collaborator deletes more, then redo: the redo's `length`
  // patch was recorded as a shrink but would now grow the array.
  describe('fitHistoryPatches on a grid a collaborator shrank further', () => {
    const filled = () => {
      const base = makeCtx();
      base.luckysheetfile[0].data = Array.from({ length: 3 }, (_v, r) =>
        Array.from({ length: 3 }, (_w, c) => ({ v: `${r}${c}` })),
      );
      base.config = base.luckysheetfile[0].config;
      return base;
    };
    const grid = (ctx: any) => ctx.luckysheetfile[0].data;
    const redoAfter = (
      edit: (d: any) => void,
      collaborator: (data: any[]) => void,
    ) => {
      const base = filled();
      const [, patches] = produceP(filled(), edit);
      const list = patches.filter(
        (p: any) => p.path[0] === 'luckysheetfile' && p.path[2] === 'data',
      );
      const [shrunk] = produceP(base, (d: any) => {
        collaborator(d.luckysheetfile[0].data);
      });
      const fitted = fitHistoryPatches(shrunk, list);
      return grid(applyPatches(fitted.ctx, fitted.patches));
    };

    it('redo of a row delete adds no missing row', () => {
      const data = redoAfter(
        (d: any) =>
          deleteRowCol(d, { type: 'row', start: 2, end: 2, id: 's1' }),
        (rows) => rows.splice(0, 2),
      );
      expect(data).toHaveLength(1);
      expect(data.every((row: any) => Array.isArray(row))).toBe(true);
    });

    it('redo of a column delete leaves no empty slots at the end of a row', () => {
      const data = redoAfter(
        (d: any) =>
          deleteRowCol(d, { type: 'column', start: 2, end: 2, id: 's1' }),
        (rows) => rows.forEach((row) => row.splice(0, 2)),
      );
      data.forEach((row: any[]) => expect(row).toHaveLength(1));
    });
  });
});
