import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addSheet,
  deleteSheet,
  editSheetName,
} from '../sheet-engine/core/modules/sheet';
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

const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const shown = d.currentSheetId;
  d.currentSheetId = tab;
  recipe(d);
  d.currentSheetId = shown;
};

/** The tab bar's rename: the edited name committed on the tab being renamed. */
const rename = (tab: string, from: string, to: string) =>
  onTab(tab, (d) =>
    editSheetName(d, { dataset: { oldText: from }, innerText: to } as never),
  );

const a1 = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.find((s) => s.id === TAB)!.data?.[0]?.[0];

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** Sheet2 holds 5 in A1, and Sheet1's A1 is `=Sheet2!A1`, on both engines. */
async function namedPair() {
  const pair = await makeBoundPair();
  const { a, b, sync } = pair;
  a.edit(addTab('t2'));
  a.edit(onTab('t2', (d) => updateCell(d, 0, 0, null, '5')));
  a.edit((d) => updateCell(d, 0, 0, null, '=Sheet2!A1'));
  sync();
  await b.binding.idle();
  return pair;
}

describe('formulas that name a tab', () => {
  it('show their text on the other engine when the tab and the formula arrive together', async () => {
    const { a, b } = await namedPair();
    expect(a1(b)).toMatchObject({ f: '=Sheet2!A1', v: 5 });
    expect(a1(b)).toMatchObject({ f: a1(a)!.f });
  });

  it('renaming the tab writes the new name into them on both engines, and they keep their value', async () => {
    const { a, b, sync } = await namedPair();
    a.edit(rename('t2', 'Sheet2', 'My Data'));
    await a.binding.idle();
    expect(a1(a)).toMatchObject({ f: "='My Data'!A1", v: 5 });
    sync();
    await b.binding.idle();
    expect(a1(b)).toMatchObject({ f: "='My Data'!A1", v: 5 });
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a value typed on the renamed tab reaches them on both engines', async () => {
    const { a, b, sync } = await namedPair();
    b.edit(rename('t2', 'Sheet2', 'Data'));
    sync();
    await a.binding.idle();
    a.edit(onTab('t2', (d) => updateCell(d, 0, 0, null, '7')));
    sync();
    await b.binding.idle();
    expect(a1(a)).toMatchObject({ f: '=Data!A1', v: 7 });
    expect(a1(b)).toMatchObject({ f: '=Data!A1', v: 7 });
  });

  it('deleting the tab turns them into #REF! on both engines, as a reopened sheet shows them', async () => {
    const { a, b, sync } = await namedPair();
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    expect(a1(a)).toMatchObject({ f: '=#REF!' });
    sync();
    await b.binding.idle();
    expect(a1(b)).toMatchObject({ f: '=#REF!', v: a1(a)!.v });
    expect(a1(await reopened(a))).toMatchObject({ f: '=#REF!' });
  });

  it('undoing the delete brings back their text and value on both engines', async () => {
    const { a, b, sync } = await namedPair();
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    expect(a1(a)).toMatchObject({ f: '=Sheet2!A1', v: 5 });
    sync();
    await b.binding.idle();
    expect(a1(b)).toMatchObject({ f: '=Sheet2!A1', v: 5 });
  });
});

describe('the same tab name added on two devices', () => {
  const names = (e: BoundEngine) => e.ctx.luckysheetfile.map((s) => s.name);
  const settle = async (p: Awaited<ReturnType<typeof makeBoundPair>>) => {
    for (let i = 0; i < 3; i += 1) {
      await p.a.binding.idle();
      await p.b.binding.idle();
      p.sync();
    }
    await p.a.binding.idle();
    await p.b.binding.idle();
  };

  it('renames the later tab on both, and a formula keeps reading its own tab', async () => {
    const p = await makeBoundPair();
    p.a.edit(addTab('tA'));
    p.b.edit(addTab('tB'));
    p.b.edit(onTab('tB', (d) => updateCell(d, 0, 0, null, '9')));
    p.b.edit((d) => updateCell(d, 0, 0, null, '=Sheet2!A1'));
    await settle(p);
    expect(names(p.a)).toEqual(['Sheet1', 'Sheet2', 'Sheet2 (2)']);
    expect(names(p.b)).toEqual(names(p.a));
    for (const engine of [p.a, p.b, await reopened(p.a)]) {
      expect(a1(engine)?.v).toBe(9);
      expect(a1(engine)?.f).toBe("='Sheet2 (2)'!A1");
    }
  });
});
