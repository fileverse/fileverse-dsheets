import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDefinedName } from '../sheet-engine/core/modules/namedRanges';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

/** A sheet as the XLSX import parses one. */
const parsed = (
  id: string,
  name: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name,
  row: 20,
  column: 6,
  order: 0,
  celldata: [
    { r: 0, c: 0, v: { v: 2, m: '2', ct: { fa: 'General', t: 'n' }, bl: 1 } },
    {
      r: 0,
      c: 1,
      v: { v: 4, m: '4', f: '=A1*2', ct: { fa: 'General', t: 'n' } },
    },
    { r: 1, c: 1, v: { v: 'site', m: 'site', ct: { fa: 'General', t: 'g' } } },
  ],
  config: {
    merge: { '3_0': { r: 3, c: 0, rs: 2, cs: 2 } },
    columnlen: { '1': 150 },
  },
  hyperlink: { '1_1': { linkType: 'webpage', linkAddress: 'https://f.io' } },
  ...extra,
});

const tabNames = (engine: BoundEngine) =>
  [...engine.ctx.luckysheetfile]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s) => s.name);

const sheetNamed = (engine: BoundEngine, name: string) =>
  engine.ctx.luckysheetfile.find((s) => s.name === name)!;

function expectImported(engine: BoundEngine, name: string) {
  const sheet = sheetNamed(engine, name);
  expect(sheet.data![0][0]).toMatchObject({ v: 2, bl: 1 });
  expect(sheet.data![0][1]).toMatchObject({ v: 4, f: '=A1*2' });
  expect(sheet.config?.merge?.['3_0']).toMatchObject({ rs: 2, cs: 2 });
  expect(sheet.config?.columnlen?.['1']).toBe(150);
  expect(sheet.hyperlink?.['1_1']).toMatchObject({
    linkAddress: 'https://f.io',
  });
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('imports', () => {
  it('an imported sheet added to the workbook shows on both engines with its content, after a reopen, and goes with one undo', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'kept'));
    a.binding.importSheets([parsed('x1', 'Data')], { replace: false });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(tabNames(engine)).toEqual(['Sheet1', 'Data']);
      expectImported(engine, 'Data');
      expect(sheetNamed(engine, 'Sheet1').data![0][0]?.v).toBe('kept');
    }
    expectImported(await reopened(b), 'Data');
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(tabNames(a)).toEqual(['Sheet1']);
    expect(tabNames(b)).toEqual(['Sheet1']);
    expect(sheetNamed(a, 'Sheet1').data![0][0]?.v).toBe('kept');
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('an import that replaces the workbook leaves only the imported sheets on both engines, and undo brings the old ones back', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 0, 0, null, 'old'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    a.binding.importSheets(
      [parsed('x1', 'One'), parsed('x2', 'Two', { order: 1 })],
      {
        replace: true,
      },
    );
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(tabNames(engine)).toEqual(['One', 'Two']);
      expectImported(engine, 'Two');
      expect(engine.ctx.luckysheetfile.map((s) => s.id)).toContain(
        engine.ctx.currentSheetId,
      );
    }
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(tabNames(engine)).toEqual(['Sheet1']);
      expect(sheetNamed(engine, 'Sheet1').data![0][0]?.v).toBe('old');
    }
  });

  it('an imported sheet whose ID an existing tab has gets a new one', async () => {
    const { a } = await makeBoundPair();
    const added = a.binding.importSheets([parsed(TAB, 'Data')], {
      replace: false,
    });
    await a.binding.idle();
    expect(added).toHaveLength(1);
    expect(added[0]).not.toBe(TAB);
    expect(a.ctx.luckysheetfile.map((s) => s.id)).toEqual([TAB, added[0]]);
    expectImported(a, 'Data');
  });

  it('a sheet imported again after its import was undone, with the same ID, has only its new content on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.importSheets([parsed('x1', 'Data')], { replace: false });
    await a.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    const other = {
      ...parsed('x1', 'Data'),
      celldata: [{ r: 5, c: 2, v: { v: 'only', m: 'only' } }],
      config: {},
      hyperlink: {},
    };
    const [again] = a.binding.importSheets([other], { replace: false });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const content = (engine: BoundEngine) =>
      (sheetNamed(engine, 'Data').data ?? [])
        .flatMap((row, r) =>
          row.map((cell, c) =>
            cell?.v == null ? null : `${r}_${c}:${cell.v}`,
          ),
        )
        .filter(Boolean);
    for (const engine of [a, b, await reopened(b)]) {
      expect(tabNames(engine)).toEqual(['Sheet1', 'Data']);
      expect(content(engine)).toEqual(['5_2:only']);
      expect(sheetNamed(engine, 'Data').config?.merge ?? {}).toEqual({});
      expect(
        sheetNamed(engine, 'Data').config?.columnlen?.['1'],
      ).toBeUndefined();
      expect(sheetNamed(engine, 'Data').hyperlink ?? {}).toEqual({});
    }
    expect(a.ctx.luckysheetfile.map((s) => s.id)).toContain(again);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("an import's defined names join the workbook's by name when added, and replace them when the import replaces the workbook", async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      addDefinedName(d, {
        name: 'Rate',
        sheetId: TAB,
        range: { row: [0, 0], column: [0, 0] },
      });
    });
    const names = [
      { name: 'Rate', sheetId: 'x1', range: { row: [1, 1], column: [1, 1] } },
      { name: 'Other', sheetId: 'x1', range: { row: [0, 1], column: [0, 0] } },
    ];
    const [added] = a.binding.importSheets([parsed('x1', 'Data')], {
      replace: false,
      names,
    });
    await a.binding.idle();
    const list = (engine: BoundEngine) =>
      engine.ctx.definedNames
        .map((dn) => `${dn.name}:${dn.sheetId === added ? 'new' : dn.sheetId}`)
        .sort();
    expect(list(a)).toEqual(['Other:new', `Rate:${TAB}`]);
    const [replaced] = a.binding.importSheets([parsed('x1', 'Data')], {
      replace: true,
      names,
    });
    await a.binding.idle();
    expect(
      a.ctx.definedNames
        .map(
          (dn) => `${dn.name}:${dn.sheetId === replaced ? 'new' : dn.sheetId}`,
        )
        .sort(),
    ).toEqual(['Other:new', 'Rate:new']);
  });
});
