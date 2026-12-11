import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setConditionRules } from '../sheet-engine/core/modules/ConditionFormat';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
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
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Rule = Record<string, unknown> & {
  cellrange: Array<{ row: number[]; column: number[] }>;
};

const listOf = (d: Context) =>
  d.luckysheetfile.find((s) => s.id === d.currentSheetId)!
    .luckysheet_conditionformat_save as Rule[];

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
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
    setConditionRules(d, {}, {}, {}, dialog(value));
  };

const keyOf = (d: Context, value: string) =>
  listOf(d).findIndex((rule) => (rule.conditionValue as string[])[0] === value);

/** The dialog's save of an edit to the rule of `value`, in the same range. */
const editRule = (value: string, next: string) => (d: Context) => {
  const key = keyOf(d, value);
  d.luckysheet_select_save = listOf(d)[key].cellrange.map((r) => ({
    row: r.row,
    column: r.column,
  })) as never;
  setConditionRules(d, {}, {}, {}, dialog(next, '#00ff00'), true, String(key));
};

/** The rules panel's delete of the rule of `value`. */
const deleteRule = (value: string) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  const list = [...listOf(d)];
  list.splice(keyOf(d, value), 1);
  sheet.luckysheet_conditionformat_save = list;
};

/** The rules panel's drag of a rule to another place in the list. */
const moveRule = (from: number, to: number) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  const list = [...listOf(d)];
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

/** Each rule as `value@rows x columns`, in list order. */
const rulesOf = (engine: BoundEngine) =>
  (
    (engine.ctx.luckysheetfile.find((s) => s.id === TAB)!
      .luckysheet_conditionformat_save ?? []) as Rule[]
  ).map(
    (rule) =>
      `${(rule.conditionValue as string[])[0]}@${rule.cellrange
        .map((r) => `${r.row.join('-')}x${r.column.join('-')}`)
        .join('+')}`,
  );

async function chunkOf(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return chunks.find((chunk) => chunk.first)!;
}

const storedRules = async (engine: BoundEngine) =>
  ((await chunkOf(engine)).cf ?? {}) as Record<string, RuleEntry>;

const valueOf = (entry: RuleEntry) =>
  ((entry.rule as Record<string, unknown>).conditionValue as string[])[0];

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

async function settle(a: BoundEngine, b: BoundEngine) {
  for (let i = 0; i < 2; i += 1) {
    sync(a.doc, b.doc);
    await a.binding.idle();
    await b.binding.idle();
  }
}

/** Both engines and a reopened store show `expected`, and no binding event fired. */
async function expectShown(a: BoundEngine, b: BoundEngine, expected: string[]) {
  expect(rulesOf(a)).toEqual(expected);
  expect(rulesOf(b)).toEqual(expected);
  expect(rulesOf(await reopened(a))).toEqual(expected);
  expect([...a.events, ...b.events]).toEqual([]);
}

/** Both engines and a reopened store show the same list, which holds `expected` in some order. */
async function expectSame(a: BoundEngine, b: BoundEngine, expected: string[]) {
  const shown = rulesOf(a);
  expect(rulesOf(b)).toEqual(shown);
  expect(rulesOf(await reopened(a))).toEqual(shown);
  expect([...shown].sort()).toEqual([...expected].sort());
  expect([...a.events, ...b.events]).toEqual([]);
  return shown;
}

/** Three rules saved one after another on columns A to C. */
async function threeRules() {
  const pair = await makeBoundPair();
  pair.a.edit(addRule([0, 4], [0, 0], '1'));
  pair.a.edit(addRule([0, 4], [1, 1], '2'));
  pair.a.edit(addRule([0, 4], [2, 2], '3'));
  await settle(pair.a, pair.b);
  return pair;
}

describe('conditional formats under concurrency', () => {
  it('a held add does not bring back the old version of a rule a collaborator edited meanwhile', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    await settle(a, b);
    const send = a.hold(addRule([0, 4], [2, 2], '7'));
    b.edit(editRule('5', '8'));
    sync(a.doc, b.doc);
    send();
    await settle(a, b);
    await expectShown(a, b, ['8@0-4x0-0', '7@0-4x2-2']);
    expect(Object.keys(await storedRules(a))).toHaveLength(2);
  });

  it('a held add does not bring back a rule a collaborator deleted meanwhile', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    await settle(a, b);
    const send = a.hold(addRule([0, 4], [2, 2], '7'));
    b.edit(deleteRule('5'));
    sync(a.doc, b.doc);
    send();
    await settle(a, b);
    await expectShown(a, b, ['7@0-4x2-2']);
    expect(Object.keys(await storedRules(a))).toHaveLength(1);
  });

  it('a held add does not copy a rule a collaborator grew meanwhile', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    await settle(a, b);
    const send = a.hold(addRule([0, 4], [2, 2], '7'));
    b.edit(insertRow(4));
    sync(a.doc, b.doc);
    send();
    await settle(a, b);
    await expectShown(a, b, ['5@0-5x0-0', '7@0-4x2-2']);
    expect(Object.keys(await storedRules(a))).toHaveLength(2);
  });

  it('a held edit of a rule a collaborator edited meanwhile leaves one rule', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '5'));
    await settle(a, b);
    const send = a.hold(editRule('5', '6'));
    b.edit(editRule('5', '8'));
    sync(a.doc, b.doc);
    send();
    await settle(a, b);
    await expectShown(a, b, ['8@0-4x0-0']);
    expect(Object.keys(await storedRules(a))).toHaveLength(1);
  });

  it("a held add does not undo a collaborator's drag meanwhile", async () => {
    const { a, b } = await threeRules();
    const send = a.hold(addRule([5, 6], [0, 0], '9'));
    b.edit(moveRule(2, 0));
    sync(a.doc, b.doc);
    send();
    await settle(a, b);
    await expectShown(a, b, [
      '3@0-4x2-2',
      '1@0-4x0-0',
      '2@0-4x1-1',
      '9@5-6x0-0',
    ]);
  });

  it('a rule dragged between two rules added at once shows there on both engines', async () => {
    const { a, b } = await makeBoundPair();
    a.edit(addRule([0, 4], [0, 0], '1'));
    await settle(a, b);
    a.edit(addRule([0, 4], [1, 1], '2'));
    b.edit(addRule([0, 4], [2, 2], '3'));
    await settle(a, b);
    const [first, second] = rulesOf(a).slice(1);
    a.edit(addRule([5, 6], [0, 0], '9'));
    a.edit(moveRule(3, 2));
    await settle(a, b);
    await expectShown(a, b, ['1@0-4x0-0', first, '9@5-6x0-0', second]);
  });

  it('a rule with a range on a row that is gone keeps one entry through later saves', async () => {
    const [docA, docB] = newSheetDocs(10, 5);
    const seed = createSheetStore(docA, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setEntry',
        tab: TAB,
        type: 'cf',
        id: 'v1cf0',
        value: {
          ranges: [
            { kind: 'cells', r1: 'r0', r2: 'r4', c1: 'c0', c2: 'c0' },
            { kind: 'cells', r1: 'r0', r2: 'gone1', c1: 'c1', c2: 'c1' },
          ],
          rule: {
            type: 'default',
            format: { textColor: '#ff0000', cellColor: null },
            conditionName: 'greaterThan',
            conditionValue: ['1'],
          },
          seq: 1,
        },
      },
    ]);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
    const a = await bindEngine(docA);
    const b = await bindEngine(docB);
    a.edit(addRule([0, 4], [3, 3], '7'));
    await settle(a, b);
    a.edit(addRule([0, 4], [4, 4], '9'));
    await settle(a, b);
    await expectShown(a, b, ['1@0-4x0-0', '7@0-4x3-3', '9@0-4x4-4']);
    expect(Object.keys(await storedRules(a))).toHaveLength(3);
  });

  it('a dragged rule keeps its entry, and only that entry is written', async () => {
    const { a, b } = await threeRules();
    const before = await storedRules(a);
    const [moved] = Object.keys(before).filter(
      (id) => valueOf(before[id]) === '3',
    );
    const seen = a.batches.length;
    a.edit(moveRule(2, 0));
    const writes = a.batches
      .slice(seen)
      .flatMap((batch) => batch.maps)
      .filter((change) => change.type === 'cf');
    await settle(a, b);
    await expectShown(a, b, ['3@0-4x2-2', '1@0-4x0-0', '2@0-4x1-1']);
    expect(
      writes.map((change) => [Object.keys(change.set), change.deleted]),
    ).toEqual([[[moved], []]]);
    const after = await storedRules(a);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const id of Object.keys(before))
      if (id !== moved) expect(after[id]).toEqual(before[id]);
    expect({ ...after[moved], seq: 0 }).toEqual({ ...before[moved], seq: 0 });
  });

  for (const dragsA of [true, false]) {
    const on = dragsA ? 'dragged on a' : 'dragged on b';

    (dragsA ? it : it.fails)(
      `a drag and a collaborator's edit of the dragged rule at the same time keep the edit, once (${on})`,
      async () => {
        const { a, b } = await threeRules();
        const ids = Object.keys(await storedRules(a)).sort();
        const [dragger, other] = dragsA ? [a, b] : [b, a];
        dragger.edit(moveRule(2, 0));
        other.edit(editRule('3', '33'));
        await settle(a, b);
        await expectSame(a, b, ['1@0-4x0-0', '2@0-4x1-1', '33@0-4x2-2']);
        expect(Object.keys(await storedRules(a)).sort()).toEqual(ids);
      },
    );

    it.fails(
      `a drag and a collaborator's delete of the dragged rule at the same time leave it deleted (${on})`,
      async () => {
        const { a, b } = await threeRules();
        const [dragger, other] = dragsA ? [a, b] : [b, a];
        dragger.edit(moveRule(2, 0));
        other.edit(deleteRule('3'));
        await settle(a, b);
        await expectShown(a, b, ['1@0-4x0-0', '2@0-4x1-1']);
        expect(Object.keys(await storedRules(a))).toHaveLength(2);
      },
    );

    it(`a drag and a collaborator's row insert above at the same time show each rule once, in the dragged order (${on})`, async () => {
      const { a, b } = await makeBoundPair();
      a.edit(addRule([0, 4], [0, 0], '1'));
      a.edit(addRule([2, 6], [1, 1], '2'));
      await settle(a, b);
      const [dragger, other] = dragsA ? [a, b] : [b, a];
      other.edit(insertRow(0, 'lefttop'));
      dragger.edit(moveRule(1, 0));
      await settle(a, b);
      await expectShown(a, b, ['2@3-7x1-1', '1@0-5x0-0']);
      expect(Object.keys(await storedRules(a))).toHaveLength(2);
    });
  }

  it('after two rules added at once, an add by one collaborator does not undo an edit by the other', async () => {
    for (const editsA of [true, false]) {
      const { a, b } = await makeBoundPair();
      a.edit(addRule([0, 4], [0, 0], '1'));
      await settle(a, b);
      a.edit(addRule([0, 4], [1, 1], '2'));
      b.edit(addRule([0, 4], [2, 2], '3'));
      await settle(a, b);
      const tied = rulesOf(a);
      const [later, column] = tied[2].split('@');
      const [editor, adder] = editsA ? [a, b] : [b, a];
      adder.edit(addRule([5, 6], [0, 0], '9'));
      editor.edit(editRule(later, `${later}${later}`));
      await settle(a, b);
      const shown = await expectSame(a, b, [
        tied[0],
        tied[1],
        `${later}${later}@${column}`,
        '9@5-6x0-0',
      ]);
      expect([shown[0], shown[3]]).toEqual(['1@0-4x0-0', '9@5-6x0-0']);
    }
  });
});

describe('validation under concurrency', () => {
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
  const NUMBER: Item = {
    type: 'number',
    type2: 'between',
    value1: '1',
    value2: '9',
    prohibitInput: false,
    hintShow: false,
    hintValue: '',
  };

  const validate =
    (rows: [number, number], cols: [number, number], rule: Item) =>
    (d: Context) => {
      const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
      const map = sheet.dataVerification ?? {};
      for (let r = rows[0]; r <= rows[1]; r += 1)
        for (let c = cols[0]; c <= cols[1]; c += 1)
          map[`${r}_${c}`] = { ...rule, rangeTxt: 'A1', checked: false };
      sheet.dataVerification = map;
    };

  const unvalidate =
    (rows: [number, number], cols: [number, number]) => (d: Context) => {
      const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
      const map = sheet.dataVerification ?? {};
      for (let r = rows[0]; r <= rows[1]; r += 1)
        for (let c = cols[0]; c <= cols[1]; c += 1) delete map[`${r}_${c}`];
    };

  const typesOf = (engine: BoundEngine) => {
    const map = (engine.ctx.luckysheetfile.find((s) => s.id === TAB)!
      .dataVerification ?? {}) as Record<string, Item>;
    return Object.fromEntries(
      Object.keys(map)
        .sort()
        .map((key) => [key, String(map[key].type)]),
    );
  };

  it('a rule saved over part of a migrated rule shows there while a collaborator edits the migrated rule', async () => {
    for (const savesA of [true, false]) {
      const [docA, docB] = newSheetDocs(10, 5);
      const seed = createSheetStore(docA, ROOT, { getFingerprint: () => '' });
      seed.apply([
        {
          op: 'setEntry',
          tab: TAB,
          type: 'dv',
          id: 'v1dv1',
          value: {
            ranges: [{ kind: 'cells', r1: 'r0', r2: 'r4', c1: 'c0', c2: 'c0' }],
            rule: DROPDOWN as never,
            seq: 1,
          },
        },
      ]);
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
      const a = await bindEngine(docA);
      const b = await bindEngine(docB);
      const [saver, other] = savesA ? [a, b] : [b, a];
      saver.edit(validate([1, 1], [0, 0], NUMBER));
      other.edit(unvalidate([3, 3], [0, 0]));
      await settle(a, b);
      const shown = typesOf(a);
      expect(shown['1_0']).toBe('number');
      expect(typesOf(b)).toEqual(shown);
      expect(typesOf(await reopened(a))).toEqual(shown);
      expect([...a.events, ...b.events]).toEqual([]);
    }
  });
});

describe("conditional formats held across a collaborator's drag", () => {
  for (const holdsA of [true, false]) {
    const on = holdsA ? 'held on a' : 'held on b';

    it(`a held edit of a rule keeps a collaborator's drag of it meanwhile (${on})`, async () => {
      const { a, b } = await threeRules();
      const [holder, other] = holdsA ? [a, b] : [b, a];
      const send = holder.hold(editRule('3', '33'));
      other.edit(moveRule(2, 0));
      sync(a.doc, b.doc);
      send();
      await settle(a, b);
      await expectShown(a, b, ['33@0-4x2-2', '1@0-4x0-0', '2@0-4x1-1']);
      expect(Object.keys(await storedRules(a))).toHaveLength(3);
    });

    it(`a held drag and a collaborator's drag meanwhile are both kept (${on})`, async () => {
      const { a, b } = await threeRules();
      const [holder, other] = holdsA ? [a, b] : [b, a];
      const send = holder.hold(moveRule(0, 2));
      other.edit(moveRule(2, 0));
      sync(a.doc, b.doc);
      send();
      await settle(a, b);
      await expectShown(a, b, ['3@0-4x2-2', '2@0-4x1-1', '1@0-4x0-0']);
      expect(Object.keys(await storedRules(a))).toHaveLength(3);
    });

    it(`a held drag between two rules a collaborator reordered meanwhile keeps the reorder (${on})`, async () => {
      const { a, b } = await threeRules();
      a.edit(addRule([0, 4], [3, 3], '4'));
      await settle(a, b);
      const [holder, other] = holdsA ? [a, b] : [b, a];
      const send = holder.hold(moveRule(0, 2));
      other.edit(moveRule(3, 0));
      sync(a.doc, b.doc);
      send();
      await settle(a, b);
      await expectShown(a, b, [
        '4@0-4x3-3',
        '2@0-4x1-1',
        '3@0-4x2-2',
        '1@0-4x0-0',
      ]);
    });
  }
});
