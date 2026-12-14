import * as Y from 'yjs';
import { original } from 'immer';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { addSheet } from '../sheet-engine/core/modules/sheet';
import { handleBold } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  cellOf,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';
import { translateRecipe } from './translate';

beforeAll(loadEngineLocale);

describe('patches the binding cannot map', () => {
  it('a patch whose sheet key is not a string is reported, though nothing differs under it', async () => {
    const { a } = await makeBoundPair();
    const sheets = a.ctx.luckysheetfile;
    const { binding } = a;
    const out = translateRecipe(
      sheets,
      sheets,
      [{ op: 'replace', path: ['luckysheetfile', 0, 7], value: undefined }],
      binding.index,
      binding.book,
      binding.merges,
      binding.validation,
      binding.conditions,
      binding.entries,
    );
    expect(out.unknown).toEqual(['luckysheetfile.7']);
    expect(out.commands).toEqual([]);
  });

  it('a whole-sheet replace that changes a key the binding does not map is reported', async () => {
    const { a } = await makeBoundPair();
    a.edit((d: Context) => {
      d.luckysheetfile[0] = {
        ...original(d.luckysheetfile[0])!,
        mystery: 1,
      } as never;
    });
    expect(a.events).toEqual([
      { type: 'unknown-patch', paths: ['luckysheetfile.mystery'] },
    ]);
  });
});

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: TAB,
  } as never);

const bold = (d: Context) => {
  d.luckysheet_select_save = [
    { row: [0, 2], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
  ];
  handleBold(d, { innerText: '' } as never);
};

const failures = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'apply-failed');

/** The engine's store rejects its next call of `method`, as a read of a broken chunk would. */
function failRead(engine: BoundEngine, method: 'readCells' | 'readTab') {
  const store = engine.store as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const real = store[method].bind(store);
  let failed = false;
  store[method] = (...args: unknown[]) => {
    if (failed) return real(...args);
    failed = true;
    return Promise.reject(new Error('read failed'));
  };
}

describe("a store read for a collaborator's change that fails", () => {
  it('for the cells of rows they inserted is reported, and the tab is drawn again from the store', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(0, 0, 'one'));
    sync();
    await b.binding.idle();
    b.edit(insertRow(0));
    b.edit(set(0, 1, 'new'));
    failRead(a, 'readCells');
    a.expectFailures(1);
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    expect(gridOf(a)).toEqual(gridOf(b));
    expect(await a.binding.selfCheck()).toBe(0);
    b.edit(set(3, 3, 'later'));
    sync();
    await a.binding.idle();
    expect(cellOf(a, 3, 3)).toMatchObject({ v: 'later' });
  });

  it('for the formats of a range they changed is reported, and the tab is drawn again from the store', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(1, 1, 'x'));
    sync();
    await b.binding.idle();
    b.edit(bold);
    failRead(a, 'readCells');
    a.expectFailures(1);
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    expect(cellOf(a, 1, 1)).toMatchObject({ v: 'x', bl: 1 });
    expect(gridOf(a)).toEqual(gridOf(b));
  });

  it('for a tab they added is reported, and the tab is read again', async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    b.edit((d) => {
      d.currentSheetId = 't2';
      updateCell(d, 0, 0, null, 'on t2');
    });
    failRead(a, 'readTab');
    a.expectFailures(1);
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([
      { type: 'apply-failed', tabs: [TAB, 't2'], error: 'Error' },
    ]);
    const t2 = a.ctx.luckysheetfile.find((s) => s.id === 't2');
    expect(t2?.data?.[0]?.[0]).toMatchObject({ v: 'on t2' });
    expect(a.ctx.luckysheetfile.map((s) => s.id)).toEqual([TAB, 't2']);
  });
});

describe('a comment anchors listener that throws', () => {
  it("does not stop a collaborator's change from being applied and recalculated", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(0, 0, '2'));
    a.edit(set(4, 0, '=A1*10'));
    sync();
    await b.binding.idle();
    let heard = 0;
    b.binding.onAnchors(() => {
      heard += 1;
      throw new Error('listener failed');
    });
    a.edit(insertRow(0));
    a.edit(set(1, 0, '3'));
    expect(() => sync()).not.toThrow();
    await b.binding.idle();
    expect(heard).toBeGreaterThan(0);
    expect(failures(b)).toEqual([]);
    expect(cellOf(b, 5, 0)).toMatchObject({ f: '=A2*10', v: 30 });
    expect(gridOf(b)).toEqual(gridOf(a));
  });
});

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** Row `r` of the engine's grid becomes one the engine cannot write a cell into, as an engine bug would leave it. */
function breakRow(engine: BoundEngine, r: number) {
  const data = [...engine.ctx.luckysheetfile[0].data!];
  data[r] = Object.freeze(new Date(0)) as never;
  engine.ctx = {
    ...engine.ctx,
    luckysheetfile: [
      { ...engine.ctx.luckysheetfile[0], data },
      ...engine.ctx.luckysheetfile.slice(1),
    ],
  };
}

describe("a collaborator's cell the engine cannot take", () => {
  it('a result they wrote for a formula clears the error this engine showed for the old result', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(0, 0, '0'));
    a.edit(set(0, 1, '=1/A1'));
    sync();
    await b.binding.idle();
    expect(cellOf(a, 0, 1)?.error).toBeDefined();
    b.store.writeResults(TAB, [{ row: 'r0', col: 'c1', result: { v: 5 } }]);
    sync();
    await a.binding.idle();
    const store = await reopened(b);
    expect(cellOf(store, 0, 1)).toMatchObject({ f: '=1/A1', v: 5 });
    expect(cellOf(store, 0, 1)?.error).toBeUndefined();
    expect(cellOf(a, 0, 1)).toMatchObject({ f: '=1/A1', v: 5 });
    expect(cellOf(a, 0, 1)?.error).toBeUndefined();
  });

  it('a cell the engine refuses is reported without its data, and its tab drawn again from the store', async () => {
    const { a, b, sync } = await makeBoundPair();
    b.edit(set(0, 1, 'theirs'));
    b.edit(set(1, 1, 'next'));
    breakRow(a, 0);
    a.expectFailures(1);
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'TypeError' },
    ]);
    expect(cellOf(a, 0, 1)).toMatchObject({ v: 'theirs' });
    expect(cellOf(a, 1, 1)).toMatchObject({ v: 'next' });
    expect(gridOf(a)).toEqual(gridOf(b));
  });

  it('a cell the engine refuses while restyling a range is reported, and its tab drawn again', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(1, 1, 'x'));
    sync();
    await b.binding.idle();
    b.edit(bold);
    breakRow(a, 0);
    a.expectFailures(1);
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'TypeError' },
    ]);
    expect(cellOf(a, 1, 1)).toMatchObject({ v: 'x', bl: 1 });
    expect(gridOf(a)).toEqual(gridOf(b));
  });

  it('a row missing from the grid is left out of a restyle without a report', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(set(1, 1, 'x'));
    sync();
    await b.binding.idle();
    b.edit(bold);
    const data = [...a.ctx.luckysheetfile[0].data!];
    data[2] = null as never;
    a.ctx = {
      ...a.ctx,
      luckysheetfile: [{ ...a.ctx.luckysheetfile[0], data }],
    };
    sync();
    await a.binding.idle();
    expect(failures(a)).toEqual([]);
    expect(cellOf(a, 1, 1)).toMatchObject({ v: 'x', bl: 1 });
  });
});
