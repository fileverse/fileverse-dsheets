import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  setConditionRules,
  updateItem,
} from '../sheet-engine/core/modules/ConditionFormat';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import { copySheet } from '../sheet-engine/core/api/sheet';
import type { Context } from '../sheet-engine/core/context';
import {
  createSheetStore,
  type RuleEntry,
  type TabChunk,
} from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Rule = Record<string, unknown> & {
  cellrange: Array<{ row: number[]; column: number[] }>;
};

const sheetOf = (engine: BoundEngine, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!;

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

const dialog = (value: string, color = '#ff0000') => ({
  rulesType: 'greaterThan',
  rulesValue: value,
  textColor: { check: true, color },
  cellColor: { check: false, color: '#ffffff' },
  betweenValue: { value1: '', value2: '' },
  dateValue: '',
  repeatValue: '0',
  projectValue: '10',
  font: {},
});

/** The conditional-format dialog's save of "greater than `value`" over a range. */
const addRule =
  (row: [number, number], column: [number, number], value: string) =>
  (d: Context) => {
    select(row, column)(d);
    setConditionRules(d, {}, {}, {}, dialog(value));
  };

/** The dialog's save of an edit to the rule at `key`, in the same range. */
const editRule = (key: number, value: string) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  const rule = sheet.luckysheet_conditionformat_save![key];
  d.luckysheet_select_save = rule.cellrange.map((r: Rule) => ({
    row: r.row,
    column: r.column,
  }));
  setConditionRules(d, {}, {}, {}, dialog(value, '#00ff00'), true, String(key));
};

/** The rules panel's delete. */
const deleteRule = (key: number) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  const list = sheet.luckysheet_conditionformat_save || [];
  list.splice(key, 1);
  sheet.luckysheet_conditionformat_save = list;
};

/** The rules panel's drag of a rule to another place in the list. */
const moveRule = (from: number, to: number) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  const list = sheet.luckysheet_conditionformat_save || [];
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  sheet.luckysheet_conditionformat_save = list;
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

/** Each rule as its type or condition, its value and the cells it covers, in list order. */
function rulesOf(engine: BoundEngine, tab = TAB) {
  return (sheetOf(engine, tab).luckysheet_conditionformat_save ?? []).map(
    (rule: Rule) => ({
      name: rule.conditionName ?? rule.type,
      value: rule.conditionValue as string[] | undefined,
      cells: rule.cellrange.map((r) => [r.row, r.column]),
      ...((rule.conditionRange as unknown[] | undefined)?.length
        ? {
            condition: (
              rule.conditionRange as Array<{ row: number[]; column: number[] }>
            ).map((r) => [r.row, r.column]),
          }
        : {}),
    }),
  );
}

async function storedRules(engine: BoundEngine, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return (chunks.find((chunk) => chunk.first)!.cf ?? {}) as Record<
    string,
    RuleEntry
  >;
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('conditional formats', () => {
  it('a rule saved here is one entry, shown on the other engine and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    sync();
    await b.binding.idle();
    const expected = [
      {
        name: 'greaterThan',
        value: ['5'],
        cells: [
          [
            [0, 4],
            [0, 0],
          ],
        ],
      },
    ];
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    expect(sheetOf(b).luckysheet_conditionformat_save![0].format).toMatchObject(
      { textColor: '#ff0000' },
    );
    expect(Object.values(await storedRules(a))).toHaveLength(1);
    expect(rulesOf(await reopened(a))).toEqual(expected);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('an edited rule keeps its entry and its place; a deleted one goes from both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    a.edit(addRule([0, 4], [1, 1], '7'));
    a.edit(addRule([0, 4], [2, 2], '9'));
    const ids = Object.keys(await storedRules(a)).sort();
    a.edit(editRule(0, '6'));
    a.edit(deleteRule(1));
    sync();
    await b.binding.idle();
    const expected = [
      {
        name: 'greaterThan',
        value: ['6'],
        cells: [
          [
            [0, 4],
            [0, 0],
          ],
        ],
      },
      {
        name: 'greaterThan',
        value: ['9'],
        cells: [
          [
            [0, 4],
            [2, 2],
          ],
        ],
      },
    ];
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    const left = Object.keys(await storedRules(a));
    expect(left).toHaveLength(2);
    expect(left.every((id) => ids.includes(id))).toBe(true);
    expect(rulesOf(await reopened(a))).toEqual(expected);
  });

  it('a rule dragged to another place shows in the same order on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    a.edit(addRule([0, 4], [1, 1], '7'));
    a.edit(addRule([0, 4], [2, 2], '9'));
    a.edit(moveRule(2, 0));
    sync();
    await b.binding.idle();
    const values = (engine: BoundEngine) =>
      rulesOf(engine).map((rule) => rule.value?.[0]);
    expect(values(a)).toEqual(['9', '5', '7']);
    expect(values(b)).toEqual(['9', '5', '7']);
    expect(values(await reopened(a))).toEqual(['9', '5', '7']);
  });

  it('rules two collaborators add at once show in the same order on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    sync();
    await b.binding.idle();
    a.edit(addRule([0, 4], [1, 1], 'from a'));
    b.edit(addRule([0, 4], [2, 2], 'from b'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(rulesOf(a)).toHaveLength(3);
    expect(rulesOf(a)).toEqual(rulesOf(b));
    expect(rulesOf(a)[0].value).toEqual(['5']);
  });

  it('undo removes a saved rule on both engines and redo brings it back', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(rulesOf(a)).toEqual([]);
    expect(rulesOf(b)).toEqual([]);
    a.binding.redo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(rulesOf(b)).toHaveLength(1);
  });

  it("a data bar saved from the toolbar's menu is an entry too", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => {
      select([0, 4], [1, 1])(d);
      updateItem(d, 'dataBar');
    });
    sync();
    await b.binding.idle();
    expect(rulesOf(b)).toEqual([
      {
        name: 'dataBar',
        value: undefined,
        cells: [
          [
            [0, 4],
            [1, 1],
          ],
        ],
      },
    ]);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a row added below a rule's range joins it, as one entry that a whole-row sort keeps on every row", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '3'));
    a.edit(insertRow(4));
    await a.binding.idle();
    const grown = [
      {
        name: 'greaterThan',
        value: ['3'],
        cells: [
          [
            [0, 5],
            [0, 0],
          ],
        ],
      },
    ];
    expect(rulesOf(a)).toEqual(grown);
    expect(Object.values(await storedRules(a))).toHaveLength(1);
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

  it("a row inserted inside a rule's range is covered without a new entry, and deleted rows shrink it, on both engines", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 1], '3'));
    a.edit(insertRow(1));
    a.edit(deleteRow(4, 5));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const expected = [
      {
        name: 'greaterThan',
        value: ['3'],
        cells: [
          [
            [0, 3],
            [0, 1],
          ],
        ],
      },
    ];
    expect(rulesOf(a)).toEqual(expected);
    expect(rulesOf(b)).toEqual(expected);
    expect(Object.values(await storedRules(a))).toHaveLength(1);
    expect(rulesOf(await reopened(a))).toEqual(expected);
  });

  it("an edit to a rule survives a collaborator's row insert inside the rule's range at the same time, whichever client wins a tie", async () => {
    for (const editsFirst of [true, false]) {
      const { a, b, sync } = await makeBoundPair();
      a.edit(addRule([0, 4], [0, 0], '5'));
      sync();
      await b.binding.idle();
      const [editor, inserter] = editsFirst ? [a, b] : [b, a];
      editor.edit(editRule(0, '8'));
      inserter.edit(insertRow(1));
      sync();
      await a.binding.idle();
      await b.binding.idle();
      const expected = [
        {
          name: 'greaterThan',
          value: ['8'],
          cells: [
            [
              [0, 5],
              [0, 0],
            ],
          ],
        },
      ];
      expect(rulesOf(a)).toEqual(expected);
      expect(rulesOf(b)).toEqual(expected);
    }
  });

  it("a copied tab gets entries of its own: deleting the copy's rule leaves the source's", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    expect(rulesOf(a, copy)).toHaveLength(1);
    sync();
    await b.binding.idle();
    expect(rulesOf(b, copy)).toEqual(rulesOf(a, TAB));
    a.edit(deleteRule(0));
    sync();
    await b.binding.idle();
    expect(rulesOf(b, TAB)).toHaveLength(1);
    expect(rulesOf(b, copy)).toEqual([]);
    expect(await storedRules(a, copy)).toEqual({});
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("rules in the migration's shape load in their order, and a cell a rule compares with follows a row inserted above it", async () => {
    const [docA, docB] = newSheetDocs(10, 5);
    const seed = createSheetStore(docA, ROOT, { getFingerprint: () => '' });
    const rule = (value: string) => ({
      type: 'default',
      format: { textColor: '#ff0000', cellColor: null },
      conditionName: 'greaterThan',
      conditionValue: [value],
    });
    seed.apply([
      {
        op: 'setEntry',
        tab: TAB,
        type: 'cf',
        id: 'v1cf1',
        value: {
          ranges: [{ kind: 'cells', r1: 'r0', r2: 'r4', c1: 'c1', c2: 'c1' }],
          rule: rule('2'),
          seq: 2,
        },
      },
      {
        op: 'setEntry',
        tab: TAB,
        type: 'cf',
        id: 'v1cf0',
        value: {
          ranges: [{ kind: 'cells', r1: 'r0', r2: 'r4', c1: 'c0', c2: 'c0' }],
          rule: {
            ...rule('1'),
            conditionRange: [
              { kind: 'cells', r1: 'r6', r2: 'r6', c1: 'c3', c2: 'c3' },
            ],
          },
          seq: 1,
        },
      },
    ]);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
    const a = await bindEngine(docA);
    const b = await bindEngine(docB);
    expect(rulesOf(a)).toEqual([
      {
        name: 'greaterThan',
        value: ['1'],
        cells: [
          [
            [0, 4],
            [0, 0],
          ],
        ],
        condition: [
          [
            [6, 6],
            [3, 3],
          ],
        ],
      },
      {
        name: 'greaterThan',
        value: ['2'],
        cells: [
          [
            [0, 4],
            [1, 1],
          ],
        ],
      },
    ]);
    a.edit(insertRow(5, 'lefttop'));
    await a.binding.idle();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
    await b.binding.idle();
    for (const engine of [a, b, await reopened(a)])
      expect(rulesOf(engine)[0].condition).toEqual([
        [
          [7, 7],
          [3, 3],
        ],
      ]);
    a.edit(editRule(1, '3'));
    expect(Object.keys(await storedRules(a)).sort()).toEqual([
      'v1cf0',
      'v1cf1',
    ]);
    expect(a.events).toEqual([]);
  });
});

describe('a rule over whole columns', () => {
  const seed = async () => {
    const [doc] = newSheetDocs(6, 4, 1);
    createSheetStore(doc, ROOT, { getFingerprint: () => '' }).apply([
      {
        op: 'setEntry',
        tab: TAB,
        type: 'cf',
        id: 'whole',
        value: {
          ranges: [{ kind: 'cols', c1: 'c1', c2: 'c1' }],
          rule: {
            type: 'default',
            conditionName: 'greaterThan',
            conditionValue: [1],
            format: { textColor: '#ff0000', cellColor: null },
          },
          seq: 1,
        },
      },
    ]);
    return bindEngine(doc);
  };
  const stored = async (engine: BoundEngine) =>
    (await storedRules(engine)).whole;

  it('covers every row and stays a whole column when edited', async () => {
    const a = await seed();
    const rules = () => sheetOf(a).luckysheet_conditionformat_save as Rule[];
    expect(rules()[0].cellrange).toEqual([{ row: [0, 5], column: [1, 1] }]);
    a.edit(editRule(0, '5'));
    expect((await stored(a)).ranges).toEqual([
      { kind: 'cols', c1: 'c1', c2: 'c1' },
    ]);
  });

  it('covers an inserted row without a new entry', async () => {
    const a = await seed();
    a.edit((d) =>
      insertRowCol(
        d,
        { type: 'row', index: 2, count: 1, direction: 'rightbottom' } as never,
        false,
      ),
    );
    expect(Object.keys(await storedRules(a))).toEqual(['whole']);
    expect((await stored(a)).ranges).toEqual([
      { kind: 'cols', c1: 'c1', c2: 'c1' },
    ]);
    expect(
      (sheetOf(a).luckysheet_conditionformat_save as Rule[])[0].cellrange,
    ).toEqual([{ row: [0, 6], column: [1, 1] }]);
  });
});
