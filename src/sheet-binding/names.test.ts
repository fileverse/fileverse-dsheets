import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  addDefinedName,
  deleteDefinedName,
  updateDefinedName,
} from '../sheet-engine/core/modules/namedRanges';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore } from '../sheet-store';
import { migrateV1 } from '../sheet-store/v1/migrate';
import { v1Doc } from '../sheet-store/v1/testing-v1';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  cellOf,
  makeBoundPair,
  newSheetDocs,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const addName =
  (
    name: string,
    row: [number, number],
    column: [number, number],
    sheetId = TAB,
  ) =>
  (d: Context) => {
    const result = addDefinedName(d, { name, sheetId, range: { row, column } });
    if (!result.ok) throw new Error(result.error);
  };

const insertRow =
  (index: number, direction: 'lefttop' | 'rightbottom' = 'rightbottom') =>
  (d: Context) =>
    insertRowCol(d, {
      type: 'row',
      index,
      count: 1,
      direction,
      id: d.currentSheetId,
      templateSourceRows: [index],
    });

const deleteRow =
  (start: number, end = start) =>
  (d: Context) =>
    deleteRowCol(d, { type: 'row', start, end, id: d.currentSheetId } as never);

/** Every name as `name: sheet!r1:r2,c1:c2`, sorted. */
const namesOf = (engine: BoundEngine) =>
  (engine.ctx.definedNames ?? [])
    .map(
      (dn) =>
        `${dn.name}: ${dn.sheetId}!${dn.range.row.join(':')},${dn.range.column.join(':')}`,
    )
    .sort();

const valueAt = (engine: BoundEngine, r: number, c: number, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!.data?.[r]?.[c]?.v;

const storedNames = (engine: BoundEngine) =>
  Object.values(engine.doc.getMap(`${ROOT}/names`).toJSON()).map(
    (value) => (value as { name: string }).name,
  );

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('defined names', () => {
  it('a name added here shows on the other engine and after a reopen, stored by row and column IDs', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addName('Rate', [1, 3], [0, 1]));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const expected = [`Rate: ${TAB}!1:3,0:1`];
    expect(namesOf(a)).toEqual(expected);
    expect(namesOf(b)).toEqual(expected);
    expect(b.ctx.definedNames[0].id).toBe(a.ctx.definedNames[0].id);
    const stored = Object.values(
      a.doc.getMap(`${ROOT}/names`).toJSON(),
    ) as Array<{ ref: { r1: unknown } }>;
    expect(stored).toHaveLength(1);
    expect(typeof stored[0].ref.r1).toBe('string');
    expect(namesOf(await reopened(a))).toEqual(expected);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a name moves with its rows when a collaborator inserts a row above it, and grows with a row inserted inside it', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addName('Rate', [2, 3], [0, 0]));
    sync();
    await b.binding.idle();
    b.edit(insertRow(0, 'lefttop'));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    for (const engine of [a, b])
      expect(namesOf(engine)).toEqual([`Rate: ${TAB}!3:4,0:0`]);
    a.edit(insertRow(3));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(namesOf(engine)).toEqual([`Rate: ${TAB}!3:5,0:0`]);
    expect(namesOf(await reopened(b))).toEqual([`Rate: ${TAB}!3:5,0:0`]);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a name's end follows its row when the row is dragged, on both engines", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addName('Rate', [2, 3], [0, 0]));
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      const ids = [...sheet.rowIds!];
      const data = [...sheet.data!];
      const order = [0, 1, 2, 4, 5, 6, 3];
      sheet.rowIds = [...order.map((i) => ids[i]), ...ids.slice(7)];
      sheet.data = [...order.map((i) => data[i]), ...data.slice(7)];
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(namesOf(engine)).toEqual([`Rate: ${TAB}!2:6,0:0`]);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('deleting the rows a name covers removes it from both engines, and undo brings it back', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addName('Rate', [2, 3], [0, 0]));
    a.edit(addName('Other', [6, 6], [0, 0]));
    a.edit(deleteRow(2, 3));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(namesOf(engine)).toEqual([`Other: ${TAB}!4:4,0:0`]);
    expect(storedNames(a)).toEqual(['Other']);
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(namesOf(engine)).toEqual([
        `Other: ${TAB}!6:6,0:0`,
        `Rate: ${TAB}!2:3,0:0`,
      ]);
  });

  it("deleting a name's tab removes the name from both engines, and undo brings it back", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit(addName('Far', [0, 1], [0, 0], 't2'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(namesOf(b)).toEqual(['Far: t2!0:1,0:0']);
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(namesOf(a)).toEqual([]);
    expect(namesOf(b)).toEqual([]);
    expect(storedNames(a)).toEqual([]);
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(namesOf(a)).toEqual(['Far: t2!0:1,0:0']);
    expect(namesOf(b)).toEqual(['Far: t2!0:1,0:0']);
  });

  it('names two collaborators add at once both stay; a deleted name goes from both', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addName('One', [0, 0], [0, 0]));
    b.edit(addName('Two', [1, 1], [1, 1]));
    await a.binding.idle();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const both = [`One: ${TAB}!0:0,0:0`, `Two: ${TAB}!1:1,1:1`];
    expect(namesOf(a)).toEqual(both);
    expect(namesOf(b)).toEqual(both);
    const id = b.ctx.definedNames.find((dn) => dn.name === 'One')!.id;
    b.edit((d) => {
      deleteDefinedName(d, id);
    });
    await b.binding.idle();
    sync();
    await a.binding.idle();
    expect(namesOf(a)).toEqual([`Two: ${TAB}!1:1,1:1`]);
    expect(namesOf(b)).toEqual([`Two: ${TAB}!1:1,1:1`]);
  });

  for (const repointer of ['a', 'b'] as const)
    it(`a name one collaborator (${repointer}) repoints keeps the repoint when the other deletes a row above it at the same time`, async () => {
      const pair = await makeBoundPair();
      const { sync } = pair;
      pair.a.edit(addName('Rate', [4, 5], [0, 0]));
      await pair.a.binding.idle();
      sync();
      await pair.b.binding.idle();
      const mover = repointer === 'a' ? pair.a : pair.b;
      const deleter = repointer === 'a' ? pair.b : pair.a;
      const id = mover.ctx.definedNames[0].id;
      mover.edit((d) => {
        updateDefinedName(d, id, { range: { row: [7, 8], column: [1, 1] } });
      });
      deleter.edit(deleteRow(0));
      await mover.binding.idle();
      await deleter.binding.idle();
      sync();
      await pair.a.binding.idle();
      await pair.b.binding.idle();
      for (const engine of [pair.a, pair.b])
        expect(namesOf(engine)).toEqual([`Rate: ${TAB}!6:7,1:1`]);
    });

  it('a formula using a repointed name gets the value of its new range on both engines, and undoing the repoint gives back the old one', async () => {
    const { a, b, sync } = await makeBoundPair();
    [1, 2, 3].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit(addName('Rate', [0, 1], [0, 0]));
    a.edit((d) => updateCell(d, 0, 2, null, '=SUM(Rate)'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(valueAt(b, 0, 2)).toBe(3);
    const id = a.ctx.definedNames[0].id;
    a.edit((d) => {
      updateDefinedName(d, id, { range: { row: [0, 2], column: [0, 0] } });
    });
    a.edit((d) => updateCell(d, 2, 0, null, '4'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(valueAt(a, 0, 2)).toBe(7);
    expect(valueAt(b, 0, 2)).toBe(7);
    expect(namesOf(b)).toEqual([`Rate: ${TAB}!0:2,0:0`]);
    a.binding.undo();
    await a.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(namesOf(a)).toEqual([`Rate: ${TAB}!0:1,0:0`]);
    expect(namesOf(b)).toEqual([`Rate: ${TAB}!0:1,0:0`]);
    expect(valueAt(a, 0, 2)).toBe(3);
    expect(valueAt(b, 0, 2)).toBe(3);
  });

  it("names in the migration's shape load, including one whose range runs past the last row", async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const seed = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'v1dn0',
        value: {
          name: 'Rate',
          ref: { t: 'range', tab: TAB, r1: 'r1', c1: 'c0', r2: 'r4', c2: 'c1' },
          scope: 'workbook',
        },
      },
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'dn_long',
        value: {
          name: 'Long',
          ref: { t: 'range', tab: TAB, r1: 'r0', c1: 'c0', r2: 40, c2: 'c0' },
          scope: 'workbook',
        },
      },
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'dn_gone',
        value: { name: 'Gone', ref: { t: 'ref-error' }, scope: 'workbook' },
      },
    ]);
    const a = await bindEngine(doc);
    expect(namesOf(a)).toEqual([
      `Long: ${TAB}!0:40,0:0`,
      `Rate: ${TAB}!1:4,0:1`,
    ]);
    expect(a.ctx.definedNames.find((dn) => dn.name === 'Rate')!.id).toBe(
      'v1dn0',
    );
  });
});

describe('the same defined name added on two devices', () => {
  const settle = async (p: Awaited<ReturnType<typeof makeBoundPair>>) => {
    for (let i = 0; i < 3; i += 1) {
      await p.a.binding.idle();
      await p.b.binding.idle();
      p.sync();
    }
    await p.a.binding.idle();
    await p.b.binding.idle();
  };

  it('keeps one when both define the same range', async () => {
    const p = await makeBoundPair();
    p.a.edit(addName('Rate', [0, 0], [0, 0]));
    p.b.edit(addName('Rate', [0, 0], [0, 0]));
    await settle(p);
    for (const engine of [p.a, p.b])
      expect(namesOf(engine)).toEqual([`Rate: ${TAB}!0:0,0:0`]);
    expect(storedNames(p.a)).toEqual(['Rate']);
  });

  it('keeps both under different names when their ranges differ', async () => {
    const p = await makeBoundPair();
    p.a.edit(addName('Rate', [0, 0], [0, 0]));
    p.b.edit(addName('rate', [1, 1], [1, 1]));
    await settle(p);
    const shown = p.a.ctx.definedNames.map((dn) => dn.name.toLowerCase());
    expect(shown.sort()).toEqual(['rate', 'rate_2']);
    expect(namesOf(p.b)).toEqual(namesOf(p.a));
  });
});

describe('a migrated name that reaches past the last row', () => {
  const migrated = () => {
    const doc = v1Doc(
      [{ id: TAB, name: 'Data', row: 5, column: 3, cells: [[0, 0, { v: 2 }]] }],
      {
        names: {
          dn1: {
            name: 'Big',
            sheetId: TAB,
            range: { row: [0, 999], column: [0, 0] },
          },
          dn2: {
            name: 'Beyond',
            sheetId: TAB,
            range: { row: [9, 11], column: [4, 4] },
          },
        },
      },
    );
    migrateV1(doc, ROOT);
    return doc;
  };

  it('is shown with its end past the grid, and a formula reads it', async () => {
    const a = await bindEngine(migrated());
    expect(namesOf(a)).toEqual([
      `Beyond: ${TAB}!9:11,4:4`,
      `Big: ${TAB}!0:999,0:0`,
    ]);
    expect(a.ctx.luckysheetfile[0].data).toHaveLength(5);
    a.edit((d) => updateCell(d, 0, 1, null, '=SUM(Big)'));
    expect(cellOf(a, 0, 1)?.v).toBe(2);
  });
});
