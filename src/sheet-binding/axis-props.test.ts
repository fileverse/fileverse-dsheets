import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  hideRowOrColumn,
  setColumnWidth,
  setRowHeight,
} from '../sheet-engine/core/api/rowcol';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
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

async function storeProps(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  const first = chunks.find((c) => c.first)!;
  return { rows: first.rowProps ?? {}, cols: first.colProps ?? {} };
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const unknownPatches = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'unknown-patch');

const rowHeight = (r: number, len: number) => (d: Context) =>
  setRowHeight(d, { [r]: len }, {}, true);

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: TAB,
  } as never);

describe('row and column settings', () => {
  it('a row height set on this engine is stored on the row ID and shown on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(rowHeight(3, 40));
    expect((await storeProps(a)).rows).toEqual({
      'r3:len': 40,
      'r3:custom': 1,
    });
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(config(b).rowlen).toEqual({ 3: 40 });
    expect(config(b).customHeight).toEqual({ 3: 1 });
    expect(b.ctx.config.rowlen).toEqual({ 3: 40 });
  });

  it('column widths and hidden columns and rows reach the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => setColumnWidth(d, { 2: 150 }, {}, true));
    a.edit((d) => hideRowOrColumn(d, ['1'], 'column'));
    a.edit((d) => hideRowOrColumn(d, ['4'], 'row'));
    const stored = await storeProps(a);
    expect(stored.cols).toEqual({
      'c2:len': 150,
      'c2:custom': 1,
      'c1:hidden': 0,
    });
    expect(stored.rows).toMatchObject({ 'r4:hidden': 0, 'r4:hiddenManual': 0 });
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(config(b).columnlen).toEqual({ 2: 150 });
    expect(config(b).colhidden).toEqual({ 1: 0 });
    expect(config(b).rowhidden).toEqual({ 4: 0 });
  });

  it('a row height stays on its row when a collaborator inserts a row above it', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(rowHeight(3, 40));
    sync();
    await b.binding.idle();
    b.edit(insertRow(0));
    sync();
    await a.binding.idle();
    expect(config(a).rowlen?.[4]).toBe(40);
    expect(config(a).rowlen?.[3]).not.toBe(40);
    const stored = await storeProps(b);
    expect(stored.rows['r3:len']).toBe(40);
    expect(
      Object.entries(stored.rows).filter(
        ([key, value]) => key.endsWith(':len') && value === 40,
      ),
    ).toHaveLength(1);
    expect(unknownPatches(b)).toEqual([]);
  });

  it('a row height moves with its row in a sort of whole rows and is not sent again', async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    [3, 1, 4, 2].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit(rowHeight(0, 40));
    sync();
    await b.binding.idle();
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, 3], column: [0, 2], row_focus: 0, column_focus: 0 } as never,
      ];
      sortSelection(d, true, 0);
    });
    const sorted = a.batches.filter((x) => x.origin === 'local').at(-1)!;
    expect(sorted.orders.map((o) => o.type)).toEqual(['rows']);
    expect(sorted.maps.filter((m) => m.type === 'rowProps')).toEqual([]);
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(config(engine).rowlen).toEqual({ 2: 40 });
  });

  it("keeps a collaborator's row height that arrives while a sort is being committed", async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    [3, 1, 4, 2].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit(rowHeight(0, 40));
    sync();
    await b.binding.idle();
    const send = a.hold((d) => {
      d.luckysheet_select_save = [
        { row: [0, 3], column: [0, 2], row_focus: 0, column_focus: 0 } as never,
      ];
      sortSelection(d, true, 0);
    });
    b.edit(rowHeight(1, 50));
    sync();
    send();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect((await storeProps(a)).rows).toMatchObject({
      'r0:len': 40,
      'r1:len': 50,
    });
    for (const engine of [a, b])
      expect(config(engine).rowlen).toEqual({ 0: 50, 2: 40 });
  });

  it('a row stored hidden with no hand or filter mark loads hidden, as rows saved before those marks did', async () => {
    const { a } = await makeBoundPair();
    a.store.apply([
      {
        op: 'setAxisProps',
        tab: TAB,
        axis: 'rows',
        props: [{ id: 'r3', prop: 'hidden', value: 0 }],
      },
    ]);
    const again = await reopened(a);
    expect(config(again).rowhidden).toEqual({ 3: 0 });
    expect(config(again).rowhidden_manual).toEqual({ 3: 0 });
  });

  it('a reopened sheet shows the stored settings at the rows they belong to', async () => {
    const { a } = await makeBoundPair();
    a.edit(rowHeight(3, 40));
    a.edit(insertRow(0));
    a.edit((d) => setColumnWidth(d, { 1: 120 }, {}, true));
    const again = await reopened(a);
    expect(config(again).rowlen?.[4]).toBe(40);
    expect(config(again).customHeight?.[4]).toBe(1);
    expect(config(again).columnlen).toEqual({ 1: 120 });
  });

  it('one undo puts the previous row height back on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(rowHeight(3, 40));
    a.edit(rowHeight(3, 60));
    sync();
    await b.binding.idle();
    expect(config(b).rowlen?.[3]).toBe(60);
    a.binding.undo();
    await a.binding.idle();
    expect(config(a).rowlen?.[3]).toBe(40);
    sync();
    await b.binding.idle();
    expect(config(b).rowlen?.[3]).toBe(40);
  });
});
