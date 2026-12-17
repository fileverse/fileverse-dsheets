import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteCellsShift,
  insertCellsShift,
} from '../sheet-engine/core/modules/cell-shift';
import { handleBold } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { initSheet } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { moveBlock, type Block } from './testing/move-block';
import {
  ROOT,
  bindEngine,
  gridOf,
  makeBoundPair,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const ids = (p: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${p}${i}`);

/** Two engines over one sheet with tabs Sheet1 (12 x 6) and Totals (5 x 3). */
async function twoTabPair() {
  const seed = new Y.Doc();
  initSheet(seed, ROOT, [
    { id: 's1', name: 'Sheet1', rows: ids('r', 12), cols: ids('c', 6) },
    { id: 's2', name: 'Totals', rows: ids('q', 5), cols: ids('d', 3) },
  ]);
  const docs = [1, 2].map((clientID) => {
    const doc = new Y.Doc();
    doc.clientID = clientID;
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed), 'remote');
    return doc;
  });
  const a = await bindEngine(docs[0]);
  const b = await bindEngine(docs[1]);
  return { a, b, sync: () => sync(a.doc, b.doc) };
}

const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const was = d.currentSheetId;
  d.currentSheetId = tab;
  recipe(d);
  d.currentSheetId = was;
};

const cell = (engine: BoundEngine, tab: number, r: number, c: number) =>
  engine.ctx.luckysheetfile[tab].data?.[r]?.[c] as {
    f?: string;
    v?: unknown;
    bl?: number;
  } | null;

const shown = (engine: BoundEngine, tab: number, r: number, c: number) => {
  const found = cell(engine, tab, r, c);
  return found?.f ? `${found.f} -> ${found.v}` : (found?.v ?? null);
};

/** The active tab's range formats as the store sees them (selection focus keys are not stored). */
const formatRanges = (engine: BoundEngine) =>
  [
    ...((engine.ctx.luckysheetfile[0].config?.cellFormatRanges as unknown[]) ??
      []),
  ]
    .map((entry) =>
      JSON.stringify(entry, (k, v) =>
        k === 'row_focus' || k === 'column_focus' ? undefined : v,
      ),
    )
    .sort();

const unknownPatches = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'unknown-patch');

/** B2 = 5 (bold), C2 = x, B3 = =B2*2, C3 = =A1; A1 = 1; formulas pointing at the block on both tabs. */
function fill(a: BoundEngine) {
  a.edit((d) => updateCell(d, 0, 0, null, '1'));
  a.edit((d) => updateCell(d, 1, 1, null, '5'));
  a.edit((d) => {
    d.luckysheetfile[0].data![1][1]!.bl = 1;
  });
  a.edit((d) => updateCell(d, 1, 2, null, 'x'));
  a.edit((d) => updateCell(d, 2, 1, null, '=B2*2'));
  a.edit((d) => updateCell(d, 2, 2, null, '=A1'));
  a.edit((d) => updateCell(d, 9, 0, null, '=B2+B3'));
  a.edit((d) => updateCell(d, 10, 0, null, '=SUM(B2:B3)'));
  a.edit(onTab('s2', (d) => updateCell(d, 0, 0, null, '=Sheet1!B2')));
}

const B2_C3: Block = { row: [1, 2], column: [1, 2] };

describe('moving cells on this engine', () => {
  it('writes the block at the target and clears the source, on both engines', async () => {
    const { a, b, sync } = await twoTabPair();
    fill(a);
    a.edit(moveBlock(B2_C3, [5, 3]));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(
        [
          [1, 1],
          [1, 2],
          [2, 1],
          [2, 2],
        ].map(([r, c]) => cell(engine, 0, r, c)),
      ).toEqual([null, null, null, null]);
      expect(shown(engine, 0, 5, 3)).toBe('5');
      expect(cell(engine, 0, 5, 3)?.bl).toBe(1);
      expect(shown(engine, 0, 5, 4)).toBe('x');
      expect(shown(engine, 0, 6, 3)).toBe('=D6*2 -> 10');
      expect(shown(engine, 0, 6, 4)).toBe('=A1 -> 1');
    }
    expect(gridOf(b)).toEqual(gridOf(a));
    expect(unknownPatches(a)).toEqual([]);
  });

  it('moves formulas on this tab and on another tab that point at the moved cells', async () => {
    const { a, b, sync } = await twoTabPair();
    fill(a);
    a.edit(moveBlock(B2_C3, [5, 3]));
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(shown(engine, 0, 9, 0)).toBe('=D6+D7 -> 15');
      expect(shown(engine, 0, 10, 0)).toBe('=SUM(D6:D7) -> 15');
      expect(shown(engine, 1, 0, 0)).toBe('=Sheet1!D6 -> 5');
    }
  });

  it('is one undo step that puts the block and the formulas back', async () => {
    const { a, b, sync } = await twoTabPair();
    fill(a);
    const before = gridOf(a);
    const steps = a.ctx.storeHistory?.undo;
    a.edit(moveBlock(B2_C3, [5, 3]));
    expect(a.ctx.storeHistory?.undo).toBe((steps ?? 0) + 1);
    a.binding.undo();
    await a.binding.idle();
    expect(gridOf(a)).toEqual(before);
    expect(shown(a, 0, 9, 0)).toBe('=B2+B3 -> 15');
    expect(shown(a, 1, 0, 0)).toBe('=Sheet1!B2 -> 5');
    sync();
    await b.binding.idle();
    expect(gridOf(b)).toEqual(before);
    expect(shown(b, 1, 0, 0)).toBe('=Sheet1!B2 -> 5');
  });

  it('moves the range formats that cover the block', async () => {
    const { a, b, sync } = await twoTabPair();
    fill(a);
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [1, 2], column: [1, 3], row_focus: 1, column_focus: 1 } as never,
      ];
      handleBold(d, { innerText: '' } as never);
    });
    a.edit(moveBlock(B2_C3, [5, 3]));
    sync();
    await b.binding.idle();
    expect(formatRanges(a)).toEqual([
      '{"row":[1,2],"column":[3,3],"bl":1}',
      '{"row":[5,6],"column":[3,4],"bl":1}',
    ]);
    expect(formatRanges(b)).toEqual(formatRanges(a));
  });
});

describe('a formula moved by a cell shift', () => {
  it('keeps its old result until a collaborator recalculates it, then both show the new one', async () => {
    const { a, b, sync } = await makeBoundPair(10, 6);
    for (const r of [0, 1, 2])
      ['a', 'b', 'c'].forEach((l, c) =>
        a.edit((d) => updateCell(d, r, c, null, `${l}${r + 1}`)),
      );
    a.edit((d) => updateCell(d, 0, 4, null, '=B3'));
    sync();
    await b.binding.idle();
    // STR-11: insert right at B2, insert down at A2, delete left at C1,
    // delete up at B1. D1 ends with =B3 over an empty B3.
    a.edit((d) =>
      insertCellsShift(d, 'right', { row: [1, 1], column: [1, 1] }),
    );
    a.edit((d) => insertCellsShift(d, 'down', { row: [1, 1], column: [0, 0] }));
    a.edit((d) => deleteCellsShift(d, 'left', { row: [0, 0], column: [2, 2] }));
    a.edit((d) => deleteCellsShift(d, 'up', { row: [0, 0], column: [1, 1] }));
    await a.binding.idle();
    expect(shown(a, 0, 2, 1)).toBeNull();
    expect(shown(a, 0, 0, 3)).toBe('=B3 -> b3');

    sync();
    await b.binding.idle();
    b.binding.flushRepairs();
    sync();
    await a.binding.idle();
    const reopened = await bindEngine(a.doc);
    for (const engine of [a, b, reopened])
      // A blank result is stored as no `v` live and `v: null` once reopened; a
      // formula reads both as blank (see formula-blank-cell.test.ts).
      expect(String(shown(engine, 0, 0, 3)).replace('undefined', 'null')).toBe(
        '=B3 -> null',
      );
    expect(gridOf(b)).toEqual(gridOf(a));
  });
});
