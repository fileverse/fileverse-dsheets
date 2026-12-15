import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { setConditionRules } from '../sheet-engine/core/modules/ConditionFormat';
import { clearFilter, createFilter } from '../sheet-engine/core/modules/filter';
import {
  addDefinedName,
  deleteDefinedName,
} from '../sheet-engine/core/modules/namedRanges';
import { deleteRowCol } from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import {
  handleBorder,
  handleMerge,
} from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import { TAB, makeBoundPair, type BoundEngine } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const select = (d: Context, row: number[], column: number[]) => {
  d.allowEdit = true;
  d.luckysheet_select_save = [
    { row, column, row_focus: row[0], column_focus: column[0] } as never,
  ];
};
const sheet = (engine: BoundEngine) => engine.ctx.luckysheetfile[0];

type Kind = {
  add: (d: Context) => void;
  remove: (d: Context) => void;
  /** How many of it the engine shows. */
  count: (engine: BoundEngine) => number;
};

const KINDS: Record<string, Kind> = {
  'conditional format': {
    add: (d) => {
      select(d, [2, 7], [0, 0]);
      setConditionRules(
        d,
        {},
        {},
        {},
        {
          rulesType: 'greaterThan',
          rulesValue: '3',
          textColor: { check: true, color: '#ff0000' },
          cellColor: { check: false, color: '#ffffff' },
          betweenValue: { value1: '', value2: '' },
          dateValue: '',
          repeatValue: '0',
          projectValue: '10',
          font: {},
        },
      );
    },
    remove: (d) => {
      d.luckysheetfile[0].luckysheet_conditionformat_save = [];
    },
    count: (e) => sheet(e).luckysheet_conditionformat_save?.length ?? 0,
  },
  'validation rule': {
    add: (d) => {
      const map = d.luckysheetfile[0].dataVerification ?? {};
      for (let r = 2; r <= 7; r += 1)
        map[`${r}_0`] = { type: 'dropdown', value1: 'x,y', value2: '' };
      d.luckysheetfile[0].dataVerification = map;
    },
    remove: (d) => {
      const map = d.luckysheetfile[0].dataVerification ?? {};
      for (let r = 2; r <= 7; r += 1) delete map[`${r}_0`];
    },
    count: (e) => Object.keys(sheet(e).dataVerification ?? {}).length,
  },
  merge: {
    add: (d) => {
      select(d, [2, 7], [0, 1]);
      handleMerge(d, 'merge-all');
    },
    remove: (d) => {
      select(d, [2, 7], [0, 1]);
      handleMerge(d, 'merge-cancel');
    },
    count: (e) => Object.keys(sheet(e).config?.merge ?? {}).length,
  },
  filter: {
    add: (d) => {
      select(d, [2, 7], [0, 1]);
      createFilter(d);
    },
    remove: clearFilter,
    count: (e) => (sheet(e).filter_select ? 1 : 0),
  },
  border: {
    add: (d) => {
      select(d, [2, 7], [0, 1]);
      handleBorder(d, 'border-all');
    },
    remove: (d) => {
      select(d, [2, 7], [0, 1]);
      handleBorder(d, 'border-none');
    },
    count: (e) =>
      (sheet(e).config?.borderInfo ?? []).filter(
        (b: { borderType?: string }) => b.borderType === 'border-all',
      ).length,
  },
  'defined name': {
    add: (d) => {
      addDefinedName(d, {
        name: 'Big',
        sheetId: TAB,
        range: { row: [2, 7], column: [0, 0] },
      });
    },
    remove: (d) => {
      deleteDefinedName(d, d.definedNames![0].id);
    },
    count: (e) => e.ctx.definedNames?.length ?? 0,
  },
  formula: {
    add: (d) => updateCell(d, 0, 3, null, '=SUM(A3:A8)'),
    remove: (d) => {
      d.luckysheetfile[0].data![0][3] = null;
    },
    count: (e) => (sheet(e).data?.[0]?.[3]?.f ? 1 : 0),
  },
};

const STRUCTURAL: Record<string, (d: Context) => void> = {
  'a delete of its end row': (d) =>
    deleteRowCol(d, {
      type: 'row',
      start: 7,
      end: 7,
      id: d.currentSheetId,
    } as never),
  'a sort over its rows': (d) => {
    select(d, [1, 7], [0, 1]);
    sortSelection(d, false, 0);
  },
};

async function run(
  kind: Kind,
  structural: (d: Context) => void,
  swap: boolean,
) {
  const pair = await makeBoundPair();
  const [a, b] = swap ? [pair.b, pair.a] : [pair.a, pair.b];
  const settle = async () => {
    for (let round = 0; round < 3; round += 1) {
      pair.sync();
      await a.binding.idle();
      await b.binding.idle();
    }
  };
  a.edit((d) => {
    for (let r = 1; r <= 7; r += 1) updateCell(d, r, 0, null, `${r}`);
  });
  a.edit(kind.add);
  await a.binding.idle();
  await settle();
  expect(kind.count(b)).toBeGreaterThan(0);
  a.edit(kind.remove);
  b.edit(structural);
  await a.binding.idle();
  await b.binding.idle();
  await settle();
  return { a, b, settle };
}

describe('a removal in one engine against a delete or sort in another', () => {
  for (const [name, kind] of Object.entries(KINDS)) {
    for (const [structuralName, structural] of Object.entries(STRUCTURAL)) {
      it(`keeps a removed ${name} removed after ${structuralName}`, async () => {
        for (const swap of [false, true]) {
          const { a, b } = await run(kind, structural, swap);
          expect(kind.count(a)).toBe(0);
          expect(kind.count(b)).toBe(0);
        }
      });
    }

    it(`keeps a removed ${name} removed when the delete is then undone`, async () => {
      for (const swap of [false, true]) {
        const { a, b, settle } = await run(
          kind,
          STRUCTURAL['a delete of its end row'],
          swap,
        );
        b.binding.undo();
        await b.binding.idle();
        await settle();
        expect(kind.count(a)).toBe(0);
        expect(kind.count(b)).toBe(0);
      }
    });
  }
});
