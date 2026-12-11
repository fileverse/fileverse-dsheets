import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleFreeze } from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const freezeAt = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
  handleFreeze(d, 'freeze-row');
};

const sheetOf = (engine: BoundEngine) => engine.ctx.luckysheetfile[0];

const storedProps = async (engine: BoundEngine) =>
  (await engine.store.open()).tabs.find((t) => t.id === TAB)!.props;

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

const unknownPatches = (engine: BoundEngine) =>
  engine.events.filter((e) => e.type === 'unknown-patch');

const FROZEN = { type: 'rangeRow', range: { row_focus: 2, column_focus: 0 } };

describe('tab settings', () => {
  it('freezing rows on this engine is a tab setting in the store, shown on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(freezeAt(2, 0));
    expect((await storedProps(a)).frozen).toEqual(FROZEN);
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(sheetOf(b).frozen).toEqual(FROZEN);
  });

  it('unfreezing removes the setting on the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(freezeAt(2, 0));
    sync();
    await b.binding.idle();
    expect(sheetOf(b).frozen).toEqual(FROZEN);
    a.edit((d) => handleFreeze(d, 'freeze-cancel'));
    expect((await storedProps(a)).frozen).toBeUndefined();
    sync();
    await b.binding.idle();
    expect(sheetOf(b).frozen).toBeUndefined();
  });

  it('tab colour and gridlines reach the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => {
      d.luckysheetfile[0].color = '#ff0000';
      d.luckysheetfile[0].showGridLines = 0 as never;
    });
    expect(await storedProps(a)).toMatchObject({
      color: '#ff0000',
      showGridLines: 0,
    });
    expect(unknownPatches(a)).toEqual([]);
    sync();
    await b.binding.idle();
    expect(sheetOf(b).color).toBe('#ff0000');
    expect(sheetOf(b).showGridLines).toBe(0);
  });

  it('zoom is a view setting: changing it sends nothing and adds no undo step', async () => {
    const { a } = await makeBoundPair();
    const steps = a.ctx.storeHistory?.undo ?? 0;
    a.edit((d) => {
      d.luckysheetfile[0].zoomRatio = 1.5;
    });
    expect((await storedProps(a)).zoom).toBeUndefined();
    expect(a.ctx.storeHistory?.undo ?? 0).toBe(steps);
    expect(unknownPatches(a)).toEqual([]);
  });

  it('a reopened sheet keeps the frozen rows', async () => {
    const { a } = await makeBoundPair();
    a.edit(freezeAt(2, 0));
    expect(sheetOf(await reopened(a)).frozen).toEqual(FROZEN);
  });

  it('one undo unfreezes on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(freezeAt(2, 0));
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    expect(sheetOf(a).frozen).toBeUndefined();
    sync();
    await b.binding.idle();
    expect(sheetOf(b).frozen).toBeUndefined();
  });
});

describe('sheet protection carried over from v1', () => {
  it("loads a tab's stored authority into its config", async () => {
    const { a } = await makeBoundPair();
    const authority = { sheet: 1, password: 'x' };
    a.store.apply([{ op: 'setTabProps', tab: TAB, props: { authority } }]);
    const engine = await reopened(a);
    expect(sheetOf(engine).config?.authority).toEqual(authority);
  });
});
