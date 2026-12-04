import sortBy from 'lodash/sortBy';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../../sheet-engine/core/modules/sort';
import {
  addSheet,
  changeSheet,
  deleteSheet,
} from '../../sheet-engine/core/modules/sheet';
import { copySheet } from '../../sheet-engine/core/api/sheet';
import { setSheetOrder } from '../../sheet-engine/core/api/workbook';
import { setConditionRules } from '../../sheet-engine/core/modules/ConditionFormat';
import type { Context } from '../../sheet-engine/core/context';
import type { Hooks } from '../../sheet-engine/core/settings';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import {
  ROOT,
  TAB,
  makeBoundPair,
  type BoundEngine,
} from '../../sheet-binding/testing/bound-engines';
import { writeCsvIntoSheet } from '../utils/csv-store-import';
import {
  editorDataBlocks,
  installHooks,
  storeAfterUpdateCell,
  watchV1Writes,
} from '../testing/store-editor';
import {
  STORE_MODE_HOOKS,
  activateAddedTab,
  hooksForMode,
} from './store-mode-hooks';

// shared-constants pulls in @fileverse/ui, which vitest cannot transform.
vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

const fetched = vi.hoisted(() => ({
  resolvers: [] as Array<(value: unknown) => void>,
}));

vi.mock('@fileverse-dev/formulajs', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  EOA: () => new Promise((resolve) => fetched.resolvers.push(resolve)),
}));

beforeAll(loadEngineLocale);

/** Hooks the store-mode Workbook keeps that write nothing, as the editor gives them. */
const quiet = new Set<string>([
  'afterActivateSheet',
  'onLocalCellEdit',
  'onCopySheetLink',
  'afterSelectionChange',
  'afterAddSheet',
]);

/**
 * The editor's hooks, with every hook that is not kept in store mode a v1
 * writer: any of them reaching the store-mode Workbook writes the v1 array.
 */
function editorHooks(engine: BoundEngine): Hooks {
  const afterUpdateCell = storeAfterUpdateCell(
    engine,
    editorDataBlocks(engine),
  );
  const writeV1 = () => engine.doc.getArray(ROOT).push([{ id: 'v1' }]);
  return new Proxy({} as Hooks, {
    get: (_, name) => {
      if (name === 'afterUpdateCell') return afterUpdateCell;
      if (typeof name === 'string' && quiet.has(name)) return () => {};
      return writeV1;
    },
  });
}

/** The Workbook's effects call its hooks after state changes; call each one the engine has. */
function fireHooks(engine: BoundEngine) {
  for (const [name, hook] of Object.entries(engine.ctx.hooks ?? {}))
    if (name !== 'afterUpdateCell' && typeof hook === 'function')
      (hook as () => void)();
}

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: d.currentSheetId,
  });

const deleteRow = (index: number) => (d: Context) =>
  deleteRowCol(d, {
    type: 'row',
    start: index,
    end: index,
    id: d.currentSheetId,
  } as never);

const moveTab = (tab: string, delta: number) => (d: Context) => {
  let at = -1;
  sortBy(d.luckysheetfile, ['order']).forEach((sheet, i) => {
    sheet.order = i;
    if (sheet.id === tab) at = i;
  });
  setSheetOrder(d, { [tab]: at + delta });
};

const greaterThan = (value: string) => (d: Context) => {
  select([0, 3], [0, 0])(d);
  setConditionRules(
    d,
    {},
    {},
    {},
    {
      rulesType: 'greaterThan',
      rulesValue: value,
      textColor: { check: true, color: '#ff0000' },
      cellColor: { check: false, color: '#ffffff' },
      betweenValue: { value1: '', value2: '' },
      dateValue: '',
      repeatValue: '0',
      projectValue: '10',
      font: {},
    },
  );
};

const timers = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a tab added with the store on', () => {
  it.each([
    [
      'a new tab',
      (d: Context) => addSheet(d, { generateSheetId: () => 't2' } as never),
    ],
    ['a copied tab', (d: Context) => copySheet(d, TAB, 't2')],
  ])('%s is shown, so typing lands on it', async (_label, add) => {
    const { a } = await makeBoundPair(6, 3);
    const activateSheet = vi.fn(({ id }: { id: string }) =>
      a.edit((d) => changeSheet(d, id)),
    );
    installHooks(
      a,
      hooksForMode(true, {
        afterAddSheet: activateAddedTab({ current: { activateSheet } }),
      }),
    );

    a.edit(add);
    await timers();

    expect(activateSheet).toHaveBeenCalledWith({ id: 't2' });
    expect(a.ctx.currentSheetId).toBe('t2');
  });
});

describe('the v1 sheet with the store on', () => {
  it('a session of edits on two editors never writes the v1 sheet array or its sibling maps', async () => {
    const { a, b, sync } = await makeBoundPair(12, 4);
    const written = [watchV1Writes(a.doc), watchV1Writes(b.doc)];
    for (const engine of [a, b])
      installHooks(engine, hooksForMode(true, editorHooks(engine)));
    expect(Object.keys(a.ctx.hooks)).toEqual([...STORE_MODE_HOOKS]);

    const step = async (engine: BoundEngine, recipe: (d: Context) => void) => {
      engine.edit(recipe);
      fireHooks(engine);
      await timers();
      await engine.binding.idle();
      sync();
      await a.binding.idle();
      await b.binding.idle();
      fireHooks(a);
      fireHooks(b);
    };

    for (const [r, text] of [
      [0, '3'],
      [1, '1'],
      [2, '2'],
      [3, '=A1+A2'],
    ] as const)
      await step(a, set(r, 0, text));
    await step(a, insertRow(1));
    await step(a, deleteRow(1));
    await step(a, (d) => {
      select([0, 2], [0, 1])(d);
      sortSelection(d, true, 0);
    });
    await step(a, (d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    await step(a, (d) => copySheet(d, TAB));
    await step(a, moveTab('t2', -1.5));
    await step(a, (d) => deleteSheet(d, 't2'));
    await step(a, (d) => changeSheet(d, TAB));
    await step(a, greaterThan('1'));
    a.binding.anchorComments([{ aliases: ['thread-1'], key: `${TAB}_2_0` }]);
    await step(a, insertRow(0));
    await step(a, set(5, 1, '=EOA("0xabc","balance","ethereum")'));
    for (const resolve of fetched.resolvers) resolve('landed');
    await timers();
    await step(a, (d) =>
      writeCsvIntoSheet(
        d,
        [
          {
            r: 8,
            c: 0,
            v: { v: 'csv', m: 'csv', ct: { fa: 'General', t: 'g' } },
          },
        ],
        {},
        'append',
      ),
    );
    await step(b, set(10, 2, 'theirs'));
    await step(b, insertRow(2));
    a.binding.undo();
    await step(a, () => {});
    a.binding.redo();
    await step(a, () => {});
    b.binding.undo();
    await step(b, () => {});

    // The session did what it says, on both editors.
    for (const engine of [a, b]) {
      const sheet = engine.ctx.luckysheetfile.find((s) => s.id === TAB)!;
      expect(engine.ctx.luckysheetfile).toHaveLength(2);
      expect(sheet.data?.[5]?.[1]?.m).toBe('landed');
      expect(sheet.luckysheet_conditionformat_save).toHaveLength(1);
      expect(Object.keys(engine.binding.commentKeys())).toEqual(['thread-1']);
    }
    expect(written).toEqual([[], []]);
    for (const engine of [a, b])
      expect(engine.doc.getArray(ROOT).length).toBe(0);
  });
});
