/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from "vitest";
import { applyPatches, enablePatches, produceWithPatches } from "immer";
import { defaultContext } from "../context";
import { loadLocale } from "../locale";
import { updateCell } from "./cell";
import {
  dropOutOfRangeCellPatches,
  ensureCellsForDataPatches,
} from "./history-calc-chain";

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
      id: "s1",
      name: "Sheet1",
      order: 0,
      status: 1,
      data: Array.from({ length: 4 }, () => Array(4).fill(null)),
      config: {},
      calcChain: [],
      row: 4,
      column: 4,
    },
  ];
  ctx.currentSheetId = "s1";
  ctx.hooks = {};
  return ctx;
};

beforeAll(() => loadLocale("en"));

const withCell = () => {
  const base = makeCtx();
  base.luckysheetfile[0].data[0][0] = {
    v: 1,
    m: "1",
    ct: { fa: "General", t: "n" },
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

describe("undo and redo after a collaborator cleared the cell", () => {
  it("without the preparation, undo throws on the null cell", () => {
    const base = withCell();
    const [afterLocal, , inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const [afterRemote] = produceP(afterLocal, (d: any) => {
      d.luckysheetfile[0].data[0][0] = null;
    });
    expect(() => applyPatches(afterRemote, inverse)).toThrow();
  });

  it("undo restores the value the edit replaced", () => {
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
      m: "1",
      ct: { fa: "General", t: "n" },
    });
  });

  it("redo writes the edited value after a collaborator cleared the cell", () => {
    const base = withCell();
    const [afterLocal, patches, inverse] = produceP(base, (d: any) => {
      updateCell(d, 0, 0, null, 2);
    });
    const undone = applyPatches(afterLocal, inverse) as any;
    const [afterRemote] = produceP(undone, (d: any) => {
      d.luckysheetfile[0].data[0][0] = null;
    });
    const redone = replay(afterRemote, patches);
    expect(cellOf(redone)).toMatchObject({ v: 2, m: "2" });
  });

  it("a property inside a missing object (ct) is made too", () => {
    const base = withCell();
    const patches: any[] = [
      {
        op: "replace",
        path: ["luckysheetfile", 0, "data", 0, 0, "ct", "fa"],
        value: "0.00",
      },
    ];
    const [cleared] = produceP(base, (d: any) => {
      d.luckysheetfile[0].data[0][0] = { v: 1 };
    });
    expect(cellOf(replay(cleared, patches)).ct).toEqual({ fa: "0.00" });
  });

  it("changes nothing when the cell exists, and skips a patch whose row is gone", () => {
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
        op: "replace",
        path: ["luckysheetfile", 0, "data", 9, 0, "v"],
        value: 1,
      },
    ];
    const [after] = produceP(base, (d: any) => {
      ensureCellsForDataPatches(d, gone);
    });
    expect(after).toBe(base);
  });

  describe("dropOutOfRangeCellPatches", () => {
    const patchAt = (r: number, c: number, op = "replace") => ({
      op,
      path: ["luckysheetfile", 0, "data", r, c, "v"],
      value: 1,
    });

    it("drops a patch whose row is gone, so applying the rest does not throw", () => {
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

    it("drops a patch whose column is gone, so no ragged row is made", () => {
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

    it("keeps in-range, whole-row, add-at-end and other-sheet patches", () => {
      const base = withCell();
      const patches: any[] = [
        patchAt(3, 3),
        patchAt(0, 4, "add"),
        { op: "replace", path: ["luckysheetfile", 0, "data", 9], value: [] },
        { op: "replace", path: ["luckysheetfile", 0, "config", "x"], value: 1 },
        {
          op: "replace",
          path: ["luckysheetfile", 5, "data", 9, 9, "v"],
          value: 1,
        },
      ];
      expect(dropOutOfRangeCellPatches(base, patches)).toEqual(patches);
    });
  });
});
