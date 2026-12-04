import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  hideRowOrColumn,
  setColumnWidth,
  setRowHeight,
} from '../sheet-engine/core/api/rowcol';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const config = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile[0].config as Record<
    string,
    Record<string, unknown> | undefined
  >;

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const deleteRows = (start: number, end: number) => (d: Context) =>
  deleteRowCol(d, { type: 'row', start, end, id: TAB } as never);

describe('rows and columns brought back by an undo', () => {
  it('an undone row delete brings the row back with its own height, on both engines and a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => setRowHeight(d, { 3: 40, 4: 60 }, {}, true));
    sync();
    await b.binding.idle();
    a.edit(deleteRows(3, 3));
    sync();
    await b.binding.idle();
    expect(config(b).rowlen).toEqual({ 3: 60 });
    a.binding.undo();
    await a.binding.idle();
    expect(config(a).rowlen).toEqual({ 3: 40, 4: 60 });
    expect(a.ctx.config.rowlen).toEqual({ 3: 40, 4: 60 });
    sync();
    await b.binding.idle();
    expect(config(b).rowlen).toEqual({ 3: 40, 4: 60 });
    expect(config(await reopened(a)).rowlen).toEqual({ 3: 40, 4: 60 });
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('an undone row delete takes no height the store does not have', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => setRowHeight(d, { 4: 60 }, {}, true));
    sync();
    await b.binding.idle();
    a.edit(deleteRows(3, 3));
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)]) {
      expect(config(engine).rowlen).toEqual({ 4: 60 });
      expect(config(engine).customHeight).toEqual({ 4: 1 });
    }
  });

  it('an undone delete of a hidden row brings it back hidden, by hand', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => hideRowOrColumn(d, ['3'], 'row'));
    a.edit((d) => setRowHeight(d, { 4: 60 }, {}, true));
    sync();
    await b.binding.idle();
    a.edit(deleteRows(3, 3));
    expect(config(a).rowhidden ?? {}).toEqual({});
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)]) {
      expect(config(engine).rowhidden).toEqual({ 3: 0 });
      expect(config(engine).rowhidden_manual).toEqual({ 3: 0 });
      expect(config(engine).rowlen).toEqual({ 4: 60 });
    }
  });

  it('an undone column delete brings the column back with its own width', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => setColumnWidth(d, { 1: 150, 2: 90 }, {}, true));
    sync();
    await b.binding.idle();
    a.edit((d) =>
      deleteRowCol(d, { type: 'column', start: 1, end: 1, id: TAB } as never),
    );
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(config(engine).columnlen).toEqual({ 1: 150, 2: 90 });
  });

  it("a collaborator's redo of a row insert keeps the inserted row's own height", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => setRowHeight(d, { 2: 40 }, {}, true));
    a.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 2,
        count: 1,
        direction: 'rightbottom',
        id: TAB,
      } as never),
    );
    a.edit((d) => setRowHeight(d, { 3: 70 }, {}, true));
    sync();
    await b.binding.idle();
    expect(config(b).rowlen).toEqual({ 2: 40, 3: 70 });
    a.binding.undo();
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(config(b).rowlen).toEqual({ 2: 40 });
    a.binding.redo();
    a.binding.redo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(config(engine).rowlen).toEqual({ 2: 40, 3: 70 });
  });
});
