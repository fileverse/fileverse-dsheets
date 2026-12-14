import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  hideRowOrColumn,
  setRowHeight,
  showRowOrColumn,
} from '../sheet-engine/core/api/rowcol';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { handleFreeze } from '../sheet-engine/core/modules/toolbar';
import {
  clearFilter,
  createFilter,
  saveFilter,
} from '../sheet-engine/core/modules/filter';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const config = (engine: BoundEngine) =>
  (engine.ctx.luckysheetfile[0].config ?? {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;

const hiddenRows = (engine: BoundEngine) =>
  Object.keys(config(engine).rowhidden ?? {})
    .map(Number)
    .sort((x, y) => x - y);

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

async function settle(a: BoundEngine, b: BoundEngine, sync: () => void) {
  for (let i = 0; i < 2; i += 1) {
    sync();
    await a.binding.idle();
    await b.binding.idle();
  }
}

/** A header in row 1 and values 1 to 4 in A2:A5, filtered on A1:B5. */
function filtered(a: BoundEngine) {
  a.edit((d) => updateCell(d, 0, 0, null, 'n'));
  a.edit((d) => updateCell(d, 0, 1, null, 'x'));
  [1, 2, 3, 4].forEach((v, i) =>
    a.edit((d) => updateCell(d, i + 1, 0, null, `${v}`)),
  );
  a.edit((d) => {
    d.luckysheet_select_save = [
      { row: [0, 4], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
    ];
    createFilter(d);
  });
}

/** Hides rows 3 and 5 (values 2 and 4) by the filter on column A. */
const hideEven = (d: Context) =>
  saveFilter(d, true, { 2: 0, 4: 0 }, { value: 'cellValue' }, 0, 4, 0, 0, 1);

const hideRow = (r: number) => (d: Context) =>
  hideRowOrColumn(d, [String(r)], 'row');

describe('rows hidden by hand and by a filter', () => {
  it('a row hidden by hand stays hidden when a collaborator removes the filter, on both engines and a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideRow(3));
    a.edit(hideEven);
    await settle(a, b, sync);
    for (const engine of [a, b]) expect(hiddenRows(engine)).toEqual([2, 3, 4]);
    b.edit(clearFilter);
    await settle(a, b, sync);
    for (const engine of [a, b, await reopened(a)]) {
      expect(hiddenRows(engine)).toEqual([3]);
      expect(config(engine).rowhidden_manual).toEqual({ 3: 0 });
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a row shown by hand that the filter also hides stays hidden until the filter goes, on both engines and a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideRow(2));
    a.edit(hideEven);
    await settle(a, b, sync);
    b.edit((d) => showRowOrColumn(d, ['2'], 'row'));
    await settle(a, b, sync);
    for (const engine of [a, b, await reopened(a)]) {
      expect(hiddenRows(engine)).toEqual([2, 4]);
      expect(config(engine).rowhidden_manual ?? {}).toEqual({});
    }
    a.edit(clearFilter);
    await settle(a, b, sync);
    for (const engine of [a, b, await reopened(b)])
      expect(hiddenRows(engine)).toEqual([]);
    expect([...a.events, ...b.events]).toEqual([]);
  });
});

describe("a collaborator's row setting while a filter edit here waits to be sent", () => {
  it('does not undo the filter on screen, and both engines and a reopen end with it', async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    a.edit(hideRow(1));
    await settle(a, b, sync);
    const send = a.hold(hideEven);
    expect(hiddenRows(a)).toEqual([1, 2, 4]);
    b.edit((d) => setRowHeight(d, { 7: 40 }, {}, true));
    sync();
    await a.binding.idle();
    expect(config(a).rowlen).toEqual({ 7: 40 });
    expect(hiddenRows(a)).toEqual([1, 2, 4]);
    const filter = a.ctx.luckysheetfile[0].filter as Record<
      string,
      { rowhidden: unknown }
    >;
    expect(filter[0]?.rowhidden).toEqual({ 2: 0, 4: 0 });
    send();
    await settle(a, b, sync);
    for (const engine of [a, b, await reopened(a)]) {
      expect(hiddenRows(engine)).toEqual([1, 2, 4]);
      expect(config(engine).rowlen).toEqual({ 7: 40 });
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a collaborator's tab setting does not undo the filter on screen either", async () => {
    const { a, b, sync } = await makeBoundPair();
    filtered(a);
    await settle(a, b, sync);
    const send = a.hold(hideEven);
    b.edit((d) => {
      d.luckysheet_select_save = [
        { row: [2, 2], column: [0, 0], row_focus: 2, column_focus: 0 } as never,
      ];
      handleFreeze(d, 'freeze-row');
    });
    sync();
    await a.binding.idle();
    expect(a.ctx.luckysheetfile[0].frozen).toMatchObject({ type: 'rangeRow' });
    expect(hiddenRows(a)).toEqual([2, 4]);
    send();
    await settle(a, b, sync);
    for (const engine of [a, b, await reopened(a)]) {
      expect(hiddenRows(engine)).toEqual([2, 4]);
      expect(engine.ctx.luckysheetfile[0].frozen).toMatchObject({
        type: 'rangeRow',
      });
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });
});
