import * as Y from 'yjs';
import sortBy from 'lodash/sortBy';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import { setSheetOrder } from '../sheet-engine/core/api/workbook';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const addTab = (id: string) => (d: Context) =>
  addSheet(d, { generateSheetId: () => id } as never);

const moveTab = (tab: string, delta: number) => (d: Context) => {
  let at = -1;
  sortBy(d.luckysheetfile, ['order']).forEach((sheet, i) => {
    sheet.order = i;
    if (sheet.id === tab) at = i;
  });
  setSheetOrder(d, { [tab]: at + delta });
};

const tabsOf = (engine: BoundEngine) =>
  sortBy(engine.ctx.luckysheetfile, ['order']).map((s) => s.id);

const storedIds = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.map((t) => t.id);

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** The engine shows a tab it has, and every tab it has is in the store's order. */
async function agrees(engine: BoundEngine, store: string[]) {
  expect(tabsOf(engine)).toEqual(store);
  expect(store).toContain(engine.ctx.currentSheetId);
}

/** A sheet an import parsed: one cell holding its name. */
const parsed = (id: string, name: string) => ({
  id,
  name,
  row: 5,
  column: 3,
  order: 0,
  celldata: [
    { r: 0, c: 0, v: { v: name, m: name, ct: { fa: 'General', t: 'g' } } },
  ],
  config: {},
});

/** Both engines on two tabs, then each deletes one of them at once: the store has none left. */
async function noTabsLeft() {
  const pair = await makeBoundPair();
  const { a, b, sync } = pair;
  a.edit(addTab('t2'));
  sync();
  await b.binding.idle();
  a.edit((d) => deleteSheet(d, 't2'));
  b.edit((d) => deleteSheet(d, TAB));
  sync();
  await a.binding.idle();
  await b.binding.idle();
  expect(await storedIds(a)).toEqual([]);
  return pair;
}

describe('the tabs each engine shows follow the store', () => {
  for (const who of ['a', 'b'] as const)
    it(`after both last tabs are deleted at once, ${who}'s undo leaves every engine on the tab it brings back`, async () => {
      const { a, b, sync } = await noTabsLeft();
      const undoer = who === 'a' ? a : b;
      undoer.binding.undo();
      await undoer.binding.idle();
      sync();
      await a.binding.idle();
      await b.binding.idle();
      const store = await storedIds(a);
      expect(store).toEqual([who === 'a' ? 't2' : TAB]);
      await agrees(a, store);
      await agrees(b, store);
      await agrees(await reopened(a), store);
      expect([...a.events, ...b.events]).toEqual([]);
    });

  it('two imports that each replace every tab, arriving together, leave only the last import', async () => {
    const { a, b } = await makeBoundPair();
    const start = Y.encodeStateVector(b.doc);
    a.binding.importSheets([parsed('x1', 'One')], { replace: true });
    await a.binding.idle();
    const first = Y.encodeStateAsUpdate(a.doc, start);
    const between = Y.encodeStateVector(a.doc);
    a.binding.importSheets([parsed('x2', 'Two')], { replace: true });
    await a.binding.idle();
    const second = Y.encodeStateAsUpdate(a.doc, between);
    Y.applyUpdate(b.doc, first, 'remote');
    Y.applyUpdate(b.doc, second, 'remote');
    await b.binding.idle();
    const store = await storedIds(b);
    expect(store).toEqual(['x2']);
    await agrees(a, store);
    await agrees(b, store);
    await agrees(await reopened(b), store);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a remount over an engine whose only tab the store no longer has keeps a tab to show, and recovers on undo', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    const send = b.hold((d) => deleteSheet(d, TAB));
    b.remount();
    a.edit((d) => deleteSheet(d, 't2'));
    sync();
    await b.binding.idle();
    send();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(await storedIds(a)).toEqual([]);
    expect(b.ctx.luckysheetfile).toHaveLength(1);
    expect(b.ctx.luckysheetfile.map((s) => s.id)).toContain(
      b.ctx.currentSheetId,
    );
    a.binding.undo();
    await a.binding.idle();
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const store = await storedIds(a);
    expect(store).toEqual(['t2']);
    await agrees(a, store);
    await agrees(b, store);
    await agrees(await reopened(b), store);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a tab added here and held, then a tab moved here, leaves the tab order the store has', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addTab('t2'));
    sync();
    await b.binding.idle();
    const send = a.hold(addTab('t3'));
    a.edit(moveTab('t2', -1.5));
    send();
    await a.binding.idle();
    const store = await storedIds(a);
    expect(store).toEqual(['t2', TAB, 't3']);
    await agrees(a, store);
    sync();
    await b.binding.idle();
    await agrees(b, store);
    await agrees(await reopened(a), store);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a tab a collaborator deleted is dropped here once its last tab comes back, with the edits on it', async () => {
    const { a, b, sync } = await noTabsLeft();
    b.binding.undo();
    await b.binding.idle();
    b.edit((d) => updateCell(d, 0, 0, null, 'back'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const store = await storedIds(b);
    expect(store).toEqual([TAB]);
    await agrees(a, store);
    expect(a.ctx.luckysheetfile[0].data?.[0]?.[0]).toMatchObject({
      v: 'back',
    });
  });
});
