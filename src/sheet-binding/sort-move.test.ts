import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  sortSelection,
  sortSheetBySelectedColumn,
} from '../sheet-engine/core/modules/sort';
import type { Context } from '../sheet-engine/core/context';
import { initSheet } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  bindEngine,
  cellOf,
  gridOf,
  makeBoundPair,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

const shown = (engine: BoundEngine, r: number, c: number) => {
  const cell = cellOf(engine, r, c) as { f?: string; v?: unknown } | null;
  return cell?.f ? `${cell.f} -> ${cell.v}` : cell?.v;
};

const localOrders = (engine: BoundEngine) =>
  engine.batches
    .filter((b) => b.origin === 'local')
    .flatMap((b) => b.orders.map((o) => o.type));

/** A, B: 3/x3, 1/x1, 4/x4, 2/x2 in rows 1-4, formulas inside and below the rows. */
function fillTable(engine: BoundEngine) {
  [3, 1, 4, 2].forEach((v, r) => {
    engine.edit((d) => updateCell(d, r, 0, null, `${v}`));
    engine.edit((d) => updateCell(d, r, 1, null, `x${v}`));
  });
  engine.edit((d) => updateCell(d, 0, 2, null, '=A1*10'));
  engine.edit((d) => updateCell(d, 8, 0, null, '=A1'));
  engine.edit((d) => updateCell(d, 9, 0, null, '=SUM(A1:A4)'));
  engine.edit((d) => updateCell(d, 10, 0, null, '=SUM(A2:A3)'));
}

describe('sorting and moving rows on this engine', () => {
  it('a sort of whole rows is one store sort, with references kept as the store keeps them', async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    fillTable(a);
    a.edit((d) => {
      select([0, 3], [0, 2])(d);
      sortSelection(d, true, 0);
    });
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(localOrders(a)).toEqual(['rows']);
    for (const engine of [a, b]) {
      expect([0, 1, 2, 3].map((r) => shown(engine, r, 0))).toEqual([
        '1',
        '2',
        '3',
        '4',
      ]);
      expect(shown(engine, 2, 1)).toBe('x3');
      expect(shown(engine, 2, 2)).toBe('=A3*10 -> 30');
      expect(shown(engine, 8, 0)).toBe('=A1 -> 1');
      expect(shown(engine, 9, 0)).toBe('=SUM(A1:A4) -> 10');
      expect(shown(engine, 10, 0)).toBe('=SUM(A2:A3) -> 5');
    }
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it("a collaborator's edits in and beside a sorted column follow their row", async () => {
    const { a, b, sync } = await makeBoundPair(8, 5);
    [5, 3, 1, 4, 2].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    sync();
    await b.binding.idle();
    // Both edit before either sees the other. Nothing sits beside A1:A5 on A,
    // so its sort moves whole rows.
    a.edit((d) => {
      select([0, 4], [0, 0])(d);
      sortSelection(d, true, 0);
    });
    b.edit((d) => updateCell(d, 1, 0, null, '99'));
    b.edit((d) => updateCell(d, 1, 2, null, 'note'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const reopened = await bindEngine(a.doc);
    for (const engine of [a, b, reopened]) {
      expect([0, 1, 2, 3, 4].map((r) => shown(engine, r, 0))).toEqual([
        '1',
        '2',
        '99',
        '4',
        '5',
      ]);
      expect([0, 1, 2, 3, 4].map((r) => shown(engine, r, 2))).toEqual([
        undefined,
        undefined,
        'note',
        undefined,
        undefined,
      ]);
    }
  });

  it('a sort of some columns of wider rows stays an edit of those cells', async () => {
    const { a, b, sync } = await makeBoundPair(12, 5);
    fillTable(a);
    a.edit((d) => updateCell(d, 0, 4, null, 'stays'));
    a.edit((d) => {
      select([0, 3], [0, 1])(d);
      sortSelection(d, true, 0);
    });
    sync();
    await b.binding.idle();
    b.binding.flushRepairs();
    sync();
    await a.binding.idle();
    expect(localOrders(a)).toEqual([]);
    expect(shown(a, 0, 0)).toBe('1');
    expect(shown(a, 0, 4)).toBe('stays');
    for (const engine of [a, b]) {
      expect(shown(engine, 8, 0)).toBe('=A1 -> 1');
      expect(shown(engine, 9, 0)).toBe('=SUM(A1:A4) -> 10');
      expect(shown(engine, 10, 0)).toBe('=SUM(A2:A3) -> 5');
    }
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('a sort of some columns leaves formulas outside the sorted cells as written', async () => {
    const { a, b, sync } = await makeBoundPair(8, 4);
    [5, 3, 1, 4, 2].forEach((v, r) => {
      a.edit((d) => updateCell(d, r, 0, null, `${v}`));
      a.edit((d) => updateCell(d, r, 1, null, `=A${r + 1}*10`));
    });
    a.edit((d) => updateCell(d, 5, 0, null, '=SUM(A1:A5)'));
    a.edit((d) => updateCell(d, 0, 2, null, '=A3'));
    a.edit((d) => {
      select([0, 4], [0, 1])(d);
      sortSelection(d, true, 0);
    });
    sync();
    await a.binding.idle();
    await b.binding.idle();
    b.binding.flushRepairs();
    sync();
    await a.binding.idle();
    const reopened = new Y.Doc();
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(a.doc));
    const later = await bindEngine(reopened);
    for (const engine of [a, b, later]) {
      expect(shown(engine, 0, 2)).toBe('=A3 -> 3');
      expect(shown(engine, 5, 0)).toBe('=SUM(A1:A5) -> 15');
      expect(shown(engine, 0, 1)).toBe('=A1*10 -> 10');
      expect(shown(engine, 4, 1)).toBe('=A5*10 -> 50');
    }
  });

  it('sorting by a column sorts the used rows whole on a wider sheet', async () => {
    const { a, b, sync } = await makeBoundPair(10, 6);
    [3, 1, 2].forEach((v, r) => {
      a.edit((d) => updateCell(d, r, 0, null, `${v}`));
      a.edit((d) => updateCell(d, r, 1, null, `x${v}`));
    });
    a.edit((d) => {
      select([0, 0], [0, 0])(d);
      sortSheetBySelectedColumn(d, true);
    });
    sync();
    expect(localOrders(a)).toEqual(['rows']);
    expect([0, 1, 2].map((r) => shown(b, r, 1))).toEqual(['x1', 'x2', 'x3']);
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('rows moved on this engine move a formula on another tab that points at them', async () => {
    const doc = new Y.Doc();
    const ids = (p: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${p}${i}`);
    initSheet(doc, ROOT, [
      { id: 's1', name: 'Sheet1', rows: ids('r', 10), cols: ids('c', 3) },
      { id: 's2', name: 'Totals', rows: ids('q', 5), cols: ids('d', 3) },
    ]);
    const a = await bindEngine(doc);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    a.edit((d) => updateCell(d, 0, 0, null, 'first'));
    a.edit((d) => {
      d.currentSheetId = 's2';
    });
    a.edit((d) => updateCell(d, 0, 0, null, '=Sheet1!A1'));
    a.edit((d) => {
      d.currentSheetId = 's1';
    });
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      const rows = [...sheet.rowIds!];
      const data = [...sheet.data!];
      sheet.rowIds = [rows[1], rows[2], rows[0], ...rows.slice(3)];
      sheet.data = [data[1], data[2], data[0], ...data.slice(3)];
    });
    expect(localOrders(a)).toEqual(['rows']);
    expect(a.ctx.luckysheetfile[1].data![0][0]).toMatchObject({
      f: '=Sheet1!A3',
    });
    const b = await bindEngine(other);
    sync(a.doc, b.doc);
    await b.binding.idle();
    expect(b.ctx.luckysheetfile[1].data![0][0]).toMatchObject({
      f: '=Sheet1!A3',
    });
  });
});
