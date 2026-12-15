import * as Y from 'yjs';
import { produce } from 'immer';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { deleteSheet } from '../sheet-engine/core/modules/sheet';
import { syncAndDemoteInactiveFlowdata } from '../sheet-engine/core/api/sheet-flowdata-lifecycle';
import type { Context } from '../sheet-engine/core/context';
import { initSheet } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  bindEngine,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

async function twoTabPair() {
  const ids = (p: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${p}${i}`);
  const seed = new Y.Doc();
  initSheet(seed, ROOT, [
    { id: 's1', name: 'Sheet1', rows: ids('r', 10), cols: ids('c', 3) },
    { id: 's2', name: 'Other', rows: ids('q', 10), cols: ids('d', 3) },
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

/** The Workbook's sheet lifecycle on load or tab switch, outside any recorded edit, as in store mode. */
function showTab(engine: BoundEngine, tab: string) {
  engine.ctx = produce(engine.ctx, (d: Context) => {
    const previous = d.currentSheetId === tab ? null : d.currentSheetId;
    d.currentSheetId = tab;
    syncAndDemoteInactiveFlowdata(d, tab, previous, true);
  });
}

const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const was = d.currentSheetId;
  d.currentSheetId = tab;
  recipe(d);
  d.currentSheetId = was;
};

const cellOn = (engine: BoundEngine, tab: number, r: number, c: number) =>
  engine.ctx.luckysheetfile[tab].data?.[r]?.[c];

describe('tabs not shown', () => {
  it("show a collaborator's edits and inserts made while another tab was shown", async () => {
    const { a, b, sync } = await twoTabPair();
    showTab(a, 's1');
    b.edit(onTab('s2', (d) => updateCell(d, 0, 0, null, 'remote')));
    b.edit(
      onTab('s2', (d) =>
        insertRowCol(d, {
          type: 'row',
          index: 0,
          count: 1,
          direction: 'lefttop',
          id: 's2',
        } as never),
      ),
    );
    sync();
    await a.binding.idle();
    showTab(a, 's2');
    expect(cellOn(a, 1, 1, 0)).toMatchObject({ v: 'remote' });
    expect(a.ctx.luckysheetfile[1].data).toHaveLength(11);
    expect(a.ctx.luckysheetfile[1].rowIds).toHaveLength(11);
    a.edit(onTab('s2', (d) => updateCell(d, 5, 1, null, 'here')));
    expect(a.events).toEqual([]);
  });

  it('rows added with the add-rows button are a store insert at the end, and typing in them is stored', async () => {
    const { a, b, sync } = await twoTabPair();
    showTab(a, 's1');
    a.edit((d) =>
      insertRowCol(
        d,
        {
          type: 'row',
          index: d.luckysheetfile[0].data!.length - 1,
          count: 100,
          direction: 'rightbottom',
          id: 's1',
        } as never,
        false,
      ),
    );
    a.edit((d) => updateCell(d, 105, 0, null, 'far down'));
    expect(a.events).toEqual([]);
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetfile[0].data).toHaveLength(110);
    expect(b.ctx.luckysheetfile[0].rowIds).toEqual(
      a.ctx.luckysheetfile[0].rowIds,
    );
    expect(cellOn(b, 0, 105, 0)).toMatchObject({ v: 'far down' });
  });
});

describe('undoing a tab delete', () => {
  it('leaves no error type on the formulas that read the tab', async () => {
    const { a, b, sync } = await twoTabPair();
    showTab(a, 's1');
    a.edit(onTab('s2', (d) => updateCell(d, 0, 0, null, '5')));
    a.edit((d) => updateCell(d, 0, 0, null, '=Other!A1'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    a.edit((d) => deleteSheet(d, 's2'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(cellOn(a, 0, 0, 0)?.ct?.t).toBe('e');
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(cellOn(engine, 0, 0, 0)?.v).toBe(5);
      expect(cellOn(engine, 0, 0, 0)?.ct?.t).not.toBe('e');
    }
  });
});
