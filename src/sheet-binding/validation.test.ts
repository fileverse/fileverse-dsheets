import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setCellValue, updateCell } from '../sheet-engine/core/modules/cell';
import { checkboxChange } from '../sheet-engine/core/modules/dataVerification';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import { copySheet } from '../sheet-engine/core/api/sheet';
import { pasteHandlerOfCopyPaste } from '../sheet-engine/core/paste/paste-internals';
import { getFlowdata, type Context } from '../sheet-engine/core/context';
import {
  createSheetStore,
  type RuleEntry,
  type TabChunk,
} from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { moveBlock } from './testing/move-block';
import {
  ROOT,
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Item = Record<string, unknown>;

const DROPDOWN: Item = {
  type: 'dropdown',
  type2: '',
  value1: 'x,y',
  value2: '',
  prohibitInput: false,
  hintShow: false,
  hintValue: '',
};

const CHECKBOX: Item = {
  type: 'checkbox',
  type2: '',
  value1: 'yes',
  value2: 'no',
  prohibitInput: false,
  hintShow: false,
  hintValue: '',
};

const sheetOf = (engine: BoundEngine, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!;

/** The validation dialog's save: the rule on every cell of the range, a checkbox's cells set unticked. */
const validate =
  (rows: [number, number], cols: [number, number], rule: Item) =>
  (d: Context) => {
    const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
    const item = { ...rule, rangeTxt: 'A1', checked: false };
    const map = sheet.dataVerification ?? {};
    const data = getFlowdata(d)!;
    for (let r = rows[0]; r <= rows[1]; r += 1)
      for (let c = cols[0]; c <= cols[1]; c += 1) {
        map[`${r}_${c}`] = item;
        if (rule.type === 'checkbox')
          setCellValue(d, r, c, data, rule.value2 as string);
      }
    sheet.dataVerification = map;
  };

/** The validation dialog's delete over one range. */
const unvalidate =
  (rows: [number, number], cols: [number, number]) => (d: Context) => {
    const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
    const map = sheet.dataVerification ?? {};
    for (let r = rows[0]; r <= rows[1]; r += 1)
      for (let c = cols[0]; c <= cols[1]; c += 1) delete map[`${r}_${c}`];
  };

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

/** The context menu's insert of one row above or below the selected row `index`. */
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

/** The engine's copy and paste of one block, pasted with its top-left cell at `to`. */
const copyPaste =
  (
    from: { row: [number, number]; column: [number, number] },
    to: [number, number],
  ) =>
  (d: Context) => {
    d.luckysheet_copy_save = {
      copyRange: [from],
      dataSheetId: d.currentSheetId,
      HasMC: false,
      RowlChange: false,
    } as never;
    select([to[0], to[0]], [to[1], to[1]])(d);
    pasteHandlerOfCopyPaste(d, d.luckysheet_copy_save);
  };

/** Each validated cell's type, and its tick for a checkbox, by `r_c`. */
function rulesOf(engine: BoundEngine, tab = TAB) {
  const out: Record<string, string> = {};
  const map = (sheetOf(engine, tab).dataVerification ?? {}) as Record<
    string,
    Item
  >;
  for (const key of Object.keys(map).sort())
    out[key] =
      map[key].type === 'checkbox'
        ? `checkbox:${map[key].checked ? 'on' : 'off'}`
        : String(map[key].type);
  return out;
}

const keys = (rows: [number, number], col: number) =>
  Array.from(
    { length: rows[1] - rows[0] + 1 },
    (_, i) => `${rows[0] + i}_${col}`,
  );

async function storedRules(engine: BoundEngine, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return (chunks.find((chunk) => chunk.first)!.dv ?? {}) as Record<
    string,
    RuleEntry
  >;
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('validation rules', () => {
  it('a rule saved on a range is one store entry, shown at the same cells on the other engine and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    sync();
    await b.binding.idle();
    const expected = Object.fromEntries(
      keys([0, 4], 0).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    expect(sheetOf(b).dataVerification['2_0']).toMatchObject({ value1: 'x,y' });
    const stored = Object.values(await storedRules(a));
    expect(stored).toHaveLength(1);
    expect(stored[0].ranges).toHaveLength(1);
    expect(stored[0].rule).not.toHaveProperty('rangeTxt');
    expect(rulesOf(await reopened(a))).toEqual(expected);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a rule removed from some of its cells stays on the rest, on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    a.edit(unvalidate([1, 2], [0, 0]));
    sync();
    await b.binding.idle();
    const expected = Object.fromEntries(
      ['0_0', '3_0', '4_0'].map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    expect(Object.values(await storedRules(a))).toHaveLength(1);
    expect(rulesOf(await reopened(a))).toEqual(expected);
    a.edit(unvalidate([0, 4], [0, 0]));
    expect(await storedRules(a)).toEqual({});
  });

  it('a checkbox ticked here is ticked on the other engine, the stored rules unchanged, and undo unticks it on both', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 2], [1, 1], CHECKBOX));
    sync();
    await b.binding.idle();
    const before = await storedRules(a);
    a.edit((d) => checkboxChange(d, 1, 1));
    await a.binding.idle();
    expect(await storedRules(a)).toEqual(before);
    sync();
    await b.binding.idle();
    const ticked = {
      '0_1': 'checkbox:off',
      '1_1': 'checkbox:on',
      '2_1': 'checkbox:off',
    };
    expect(rulesOf(a)).toEqual(ticked);
    expect(rulesOf(b)).toEqual(ticked);
    expect(sheetOf(b).data![1][1]).toMatchObject({ v: 'yes' });
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const unticked = { ...ticked, '1_1': 'checkbox:off' };
    expect(rulesOf(a)).toEqual(unticked);
    expect(rulesOf(b)).toEqual(unticked);
  });

  it('two collaborators ticking different checkboxes of one rule at once keep both ticks', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 2], [1, 1], CHECKBOX));
    sync();
    await b.binding.idle();
    a.edit((d) => checkboxChange(d, 0, 1));
    b.edit((d) => checkboxChange(d, 2, 1));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const both = {
      '0_1': 'checkbox:on',
      '1_1': 'checkbox:off',
      '2_1': 'checkbox:on',
    };
    expect(rulesOf(a)).toEqual(both);
    expect(rulesOf(b)).toEqual(both);
  });

  it('a row added below a rule gets it, as one entry that a whole-row sort keeps on every row', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    a.edit(insertRow(4));
    await a.binding.idle();
    const grown = Object.fromEntries(
      keys([0, 5], 0).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(grown);
    const stored = Object.values(await storedRules(a));
    expect(stored).toHaveLength(1);
    expect(stored[0].ranges).toHaveLength(1);
    [6, 5, 4, 3, 2, 1].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit((d) => {
      select([0, 5], [0, 4])(d);
      sortSelection(d, true, 0);
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(sheetOf(b).data![0][0]).toMatchObject({ m: '1' });
    expect(rulesOf(a)).toEqual(grown);
    expect(rulesOf(b)).toEqual(grown);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a whole-row sort that moves rows across a rule's edge leaves the rule at its rows' places, on both engines", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 2], [1, 1], DROPDOWN));
    [6, 5, 4, 3, 2, 1].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit((d) => {
      select([0, 5], [0, 4])(d);
      sortSelection(d, true, 0);
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(sheetOf(b).data![0][0]).toMatchObject({ m: '1' });
    const kept = Object.fromEntries(
      keys([0, 2], 1).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(kept);
    expect(rulesOf(b)).toEqual(kept);
    expect(rulesOf(await reopened(a))).toEqual(kept);
  });

  it('a whole-row sort moves a one-cell rule with its row once, on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 0], [1, 1], DROPDOWN));
    [2, 3, 1].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit((d) => {
      select([0, 2], [0, 1])(d);
      sortSelection(d, true, 0);
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(sheetOf(b).data![1][0]).toMatchObject({ m: '2' });
    const moved = { '1_1': 'dropdown' };
    expect(rulesOf(a)).toEqual(moved);
    expect(rulesOf(b)).toEqual(moved);
    expect(rulesOf(await reopened(a))).toEqual(moved);
  });

  it('a row added above a rule gets it, and a collaborator sees the same', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([2, 4], [0, 0], DROPDOWN));
    sync();
    await b.binding.idle();
    a.edit(insertRow(2, 'lefttop'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const grown = Object.fromEntries(
      keys([2, 5], 0).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(grown);
    expect(rulesOf(b)).toEqual(grown);
    expect(Object.values(await storedRules(a))).toHaveLength(1);
  });

  it('a row inserted inside a rule is covered on both engines, and a deleted row leaves the rest', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    a.edit(insertRow(1));
    a.edit(deleteRow(3, 4));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const expected = Object.fromEntries(
      keys([0, 3], 0).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    expect(Object.values(await storedRules(a))).toHaveLength(1);
    expect(rulesOf(await reopened(a))).toEqual(expected);
  });

  it("a rule removed from a cell next to a collaborator's new row, before that row arrives, leaves the new row covered", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    sync();
    await b.binding.idle();
    const send = b.hold(unvalidate([2, 2], [0, 0]));
    a.edit(insertRow(2));
    sync();
    send();
    await b.binding.idle();
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const expected = Object.fromEntries(
      ['0_0', '1_0', '3_0', '4_0', '5_0'].map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
  });

  it('a paste copies the rule with the cells, and undo removes the copy on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 1], [0, 0], DROPDOWN));
    a.edit(copyPaste({ row: [0, 1], column: [0, 0] }, [5, 2]));
    sync();
    await b.binding.idle();
    const pasted = {
      '0_0': 'dropdown',
      '1_0': 'dropdown',
      '5_2': 'dropdown',
      '6_2': 'dropdown',
    };
    expect(rulesOf(a)).toEqual(pasted);
    expect(rulesOf(b)).toEqual(pasted);
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const original = { '0_0': 'dropdown', '1_0': 'dropdown' };
    expect(rulesOf(a)).toEqual(original);
    expect(rulesOf(b)).toEqual(original);
  });

  it('a moved block takes its rule with it, on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    a.edit((d) => updateCell(d, 1, 0, null, 'x'));
    a.edit(moveBlock({ row: [1, 2], column: [0, 0] }, [6, 3]));
    sync();
    await b.binding.idle();
    const moved = {
      '0_0': 'dropdown',
      '3_0': 'dropdown',
      '4_0': 'dropdown',
      '6_3': 'dropdown',
      '7_3': 'dropdown',
    };
    expect(sheetOf(a).data![6][3]).toMatchObject({ v: 'x' });
    expect(rulesOf(a)).toEqual(moved);
    expect(rulesOf(b)).toEqual(moved);
    expect(rulesOf(await reopened(a))).toEqual(moved);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a copied tab gets entries of its own: removing one from the copy leaves the source's", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(validate([0, 2], [0, 0], DROPDOWN));
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    sync();
    await b.binding.idle();
    expect(rulesOf(b, copy)).toEqual(rulesOf(a, TAB));
    a.edit(unvalidate([0, 2], [0, 0]));
    sync();
    await b.binding.idle();
    const source = Object.fromEntries(
      keys([0, 2], 0).map((k) => [k, 'dropdown']),
    );
    expect(rulesOf(b, TAB)).toEqual(source);
    expect(rulesOf(b, copy)).toEqual({});
    expect(await storedRules(a, copy)).toEqual({});
    expect(Object.values(await storedRules(a, TAB))).toHaveLength(1);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("rules in the migration's shape load with ticks from their cells, and an edit to one cell keeps the rest", async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const seed = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setCells',
        tab: TAB,
        cells: [{ row: 'r1', col: 'c1', content: { v: 'yes' } }],
      },
      {
        op: 'setEntry',
        tab: TAB,
        type: 'dv',
        id: 'v1dv1',
        value: {
          ranges: [
            { kind: 'cells', r1: 'r0', r2: 'r2', c1: 'c1', c2: 'c1' },
            { kind: 'cells', r1: 'r5', r2: 'r5', c1: 'c1', c2: 'c1' },
          ],
          rule: { ...CHECKBOX, checked: true },
        },
      },
    ]);
    const a = await bindEngine(doc);
    expect(rulesOf(a)).toEqual({
      '0_1': 'checkbox:off',
      '1_1': 'checkbox:on',
      '2_1': 'checkbox:off',
      '5_1': 'checkbox:off',
    });
    a.edit(unvalidate([2, 2], [1, 1]));
    await a.binding.idle();
    const again = await reopened(a);
    expect(rulesOf(again)).toEqual({
      '0_1': 'checkbox:off',
      '1_1': 'checkbox:on',
      '5_1': 'checkbox:off',
    });
    expect(a.events).toEqual([]);
  });
});

describe('validation and other engines', () => {
  it('both engines agree after a collaborator saves a rule over cells this engine removes one from at once', async () => {
    const [docA, docB] = newSheetDocs();
    const a = await bindEngine(docA);
    const b = await bindEngine(docB);
    a.edit(validate([0, 4], [0, 0], DROPDOWN));
    sync(a.doc, b.doc);
    await b.binding.idle();
    a.edit(validate([0, 4], [2, 2], CHECKBOX));
    b.edit(unvalidate([0, 0], [0, 0]));
    sync(a.doc, b.doc);
    await a.binding.idle();
    await b.binding.idle();
    expect(rulesOf(a)).toEqual(rulesOf(b));
    expect(rulesOf(a)['0_0']).toBeUndefined();
    expect(rulesOf(a)['0_2']).toBe('checkbox:off');
  });
});
