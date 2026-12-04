import type { Page } from '@playwright/test';
import { focusGrid, reloadReady, typeAt } from '../ui/sheet';
import { cellMenu, colMenu, rowMenu } from '../ui/menus';
import { dragFillTo, dragMoveTo, selectRange } from '../ui/grid';
import { addTab, clickTab } from '../ui/tabs';
import {
  copySelection,
  cutSelection,
  fillSelection,
  mustChange,
  pasteAt,
} from '../ui/edit';
import { createFilter, filterOut } from '../ui/panels';
import { mergeCells, toolbarToggle } from '../ui/toolbar';
import { checkpoint } from './checkpoint';
import type { Snapshot } from '../read/types';
import { scenario, type Scenario, type Steps } from './model';

export const column = async (page: Page, col: string, values: string[]) => {
  for (const [i, v] of values.entries())
    await typeAt(page, `${col}${i + 1}`, v);
};

export const row = async (page: Page, r: number, values: string[]) => {
  for (const [i, v] of values.entries())
    await typeAt(page, `${String.fromCharCode(65 + i)}${r}`, v);
};

const twoTabs: Steps = async (page) => {
  await column(page, 'A', ['1', '2', '3', '4', '5']);
  await addTab(page);
  await clickTab(page, 'Sheet2');
  await typeAt(page, 'A1', '=Sheet1!A3');
  await typeAt(page, 'A2', '=SUM(Sheet1!A1:A5)');
  await clickTab(page, 'Sheet1');
};

export const STR_01 = scenario(
  'STR-01',
  'Row inserts above and below, with same-tab and cross-tab references',
  async (page) => {
    await twoTabs(page);
    await typeAt(page, 'B1', '=SUM(A1:A5)');
    await typeAt(page, 'C1', '=A4');
    await rowMenu(page, 3, 'Insert 1 rows above');
    await rowMenu(page, 6, 'Insert 1 rows below');
    await typeAt(page, 'A3', '100');
    await typeAt(page, 'A7', '1000');
  },
);

export const STR_02 = scenario(
  'STR-02',
  'Column inserts left and right, with same-tab and cross-tab references',
  async (page) => {
    await row(page, 1, ['1', '2', '3', '4', '5']);
    await typeAt(page, 'F1', '=SUM(A1:E1)');
    await addTab(page);
    await clickTab(page, 'Sheet2');
    await typeAt(page, 'A1', '=Sheet1!C1');
    await clickTab(page, 'Sheet1');
    await colMenu(page, 'C', 'Insert 1 columns to the left');
    await colMenu(page, 'D', 'Insert 1 columns to the right');
    await typeAt(page, 'C1', '100');
    await typeAt(page, 'E1', '1000');
  },
);

export const STR_03 = scenario(
  'STR-03',
  'Row and column deletes give #REF!',
  async (page) => {
    await column(page, 'A', ['1', '2', '3', '4', '5']);
    await typeAt(page, 'C1', '=A5');
    await typeAt(page, 'C2', '=SUM(A1:A5)');
    await typeAt(page, 'E1', '7');
    await typeAt(page, 'F1', '=E1*2');
    await rowMenu(page, 5, 'Delete selected Row');
    await colMenu(page, 'E', 'Delete selected Column');
  },
);

const insertDelete: Steps = async (page) => {
  await rowMenu(page, 2, 'Insert 1 rows above');
  await rowMenu(page, 6, 'Delete selected Row');
};

export const STR_04 = scenario(
  'STR-04',
  'Inserts and deletes with dependents on a tab not opened since load',
  async (page) => {
    await twoTabs(page);
    await reloadReady(page);
    await insertDelete(page);
  },
  {
    twoWindows: {
      setup: twoTabs,
      a: insertDelete,
      b: async () => undefined,
      order: 'a-then-b',
      convergesInV1: true,
    },
  },
);

const sortSetup: Steps = async (page) => {
  await column(page, 'A', ['5', '3', '1', '4', '2']);
  await column(page, 'B', ['=A1*10', '=A2*10', '=A3*10', '=A4*10', '=A5*10']);
  await typeAt(page, 'A6', '=SUM(A1:A5)');
  await typeAt(page, 'C1', '=A3');
};

const sortIt: Steps = async (page) => {
  await selectRange(page, 'A1:B5');
  await cellMenu(page, 'A1', 'Ascending sort');
};

export const sortCheck = (snap: Snapshot): string[] => {
  const cells = snap.tabs[0]?.cells ?? {};
  const want: Record<string, [string | null, string]> = {
    A6: ['=SUM(A1:A5)', '15'],
    C1: ['=A3', '3'],
  };
  for (let r = 1; r <= 5; r += 1) {
    want[`A${r}`] = [null, String(r)];
    want[`B${r}`] = [`=A${r}*10`, String(r * 10)];
  }
  const show = (formula: string | null, text: string | null | undefined) =>
    formula ? `${formula} ${JSON.stringify(text)}` : JSON.stringify(text);
  return Object.keys(want)
    .sort()
    .flatMap((ref) => {
      const [formula, text] = want[ref];
      const got = cells[ref];
      if ((got?.formula ?? null) === formula && got?.text === text) return [];
      return [
        `${ref} is ${show(got?.formula ?? null, got?.text)}, want ${show(formula, text)}`,
      ];
    });
};

export const STR_05 = scenario(
  'STR-05',
  'Sort a range that holds formulas, with formulas outside it',
  async (page) => {
    await sortSetup(page);
    await sortIt(page);
  },
  {
    // A sort of some columns leaves formulas beside it as written, with their
    // new results. main rewrites them to follow the moved rows.
    intended: [
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'C1',
        field: 'text',
        left: '1',
        right: '3',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'C1',
        field: 'formula',
        left: '=A1',
        right: '=A3',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'C1',
        field: 'value',
        left: 1,
        right: 3,
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'A6',
        field: 'formula',
        left: '=SUM(A5:A2)',
        right: '=SUM(A1:A5)',
      },
    ],
    twoWindows: {
      setup: sortSetup,
      a: sortIt,
      b: async () => undefined,
      order: 'a-then-b',
      convergesInV1: false,
      check: sortCheck,
    },
  },
);

export const STR_06 = scenario(
  'STR-06',
  'Filter apply, then clear',
  async (page) => {
    await column(page, 'A', ['name', 'a', 'b', 'c', 'b']);
    await column(page, 'B', ['n', '1', '2', '3', '4']);
    await createFilter(page, 'A1:B5');
    await filterOut(page, 0, 'b');
    await checkpoint(page, 'filtered');
    await selectRange(page, 'A1');
    await toolbarToggle(page, 'filter');
  },
);

export const STR_07 = scenario(
  'STR-07',
  'Hide and unhide rows and columns',
  async (page) => {
    await column(page, 'A', ['1', '2', '3', '4', '5', '6']);
    await row(page, 1, ['1', 'b', 'c', 'd', 'e', 'f']);
    await rowMenu(page, 5, 'Hide selected Row');
    await rowMenu(page, 3, 'Hide selected Row');
    await colMenu(page, 'E', 'Hide selected Column');
    await colMenu(page, 'C', 'Hide selected Column');
    await checkpoint(page, 'hidden');
    await focusGrid(page);
    await mustChange(page, 'unhide all rows', () =>
      page.keyboard.press('ControlOrMeta+Shift+9'),
    );
  },
);

export const STR_08 = scenario(
  'STR-08',
  'Move cells by dragging their border',
  async (page) => {
    await column(page, 'A', ['1', '2', '3']);
    await typeAt(page, 'C1', '=SUM(A1:A3)');
    await typeAt(page, 'C2', '=A2');
    await selectRange(page, 'A1:A3');
    await dragMoveTo(page, 'E7');
  },
);

export const STR_09 = scenario(
  'STR-09',
  'Cut and paste, and copy and paste, of formula cells',
  async (page) => {
    await column(page, 'A', ['2', '3']);
    await typeAt(page, 'B1', '=A1*3');
    await typeAt(page, 'B2', '=A1+A2');
    await cutSelection(page, 'B1');
    await pasteAt(page, 'D4');
    await copySelection(page, 'B2');
    await pasteAt(page, 'D6:D7');
  },
);

export const STR_10 = scenario(
  'STR-10',
  'Drag-fill down and right, and fill a selection with Ctrl+Enter',
  async (page) => {
    await column(page, 'A', ['1', '2']);
    await selectRange(page, 'A1:A2');
    await dragFillTo(page, 'A6');
    await typeAt(page, 'B1', '=A1*2');
    await selectRange(page, 'B1');
    await dragFillTo(page, 'B6');
    await typeAt(page, 'C1', 'x');
    await selectRange(page, 'C1');
    await dragFillTo(page, 'F1');
    await fillSelection(page, 'H1:I3', '=A1+1');
  },
);

export const STR_11 = scenario(
  'STR-11',
  'Insert and delete cells with each shift',
  async (page) => {
    for (const r of [1, 2, 3]) await row(page, r, [`a${r}`, `b${r}`, `c${r}`]);
    await typeAt(page, 'E1', '=B3');
    await selectRange(page, 'B2');
    await cellMenu(page, 'B2', 'Insert cells', 'Insert cells and shift right');
    await selectRange(page, 'A2');
    await cellMenu(page, 'A2', 'Insert cells', 'Insert cells and shift down');
    await selectRange(page, 'C1');
    await cellMenu(page, 'C1', 'Delete cells', 'Delete cells and shift left');
    await selectRange(page, 'B1');
    await cellMenu(page, 'B1', 'Delete cells', 'Delete cells and shift up');
  },
  {
    // A cell shift moves D1's =B3 without recalculating it, so it keeps "b3"
    // over an empty B3. In store mode window B recalculates what it receives
    // and writes 0 back.
    intended: [
      {
        leg: 'two-windows',
        tab: 'Sheet1',
        cell: 'D1',
        field: 'text',
        left: 'b3',
        right: '0',
      },
      {
        leg: 'two-windows',
        tab: 'Sheet1',
        cell: 'D1',
        field: 'value',
        left: 'b3',
        right: 0,
      },
    ],
  },
);

export const STR_12 = scenario(
  'STR-12',
  'Merges around row and column inserts and deletes',
  async (page) => {
    await typeAt(page, 'B2', 'top');
    await selectRange(page, 'B2:C3');
    await mergeCells(page, 'Merge all');
    await typeAt(page, 'E5', 'h');
    await selectRange(page, 'E5:F5');
    await mergeCells(page, 'Merge Horizontally');
    await rowMenu(page, 2, 'Insert 1 rows above');
    await colMenu(page, 'B', 'Insert 1 columns to the left');
    await rowMenu(page, 1, 'Delete selected Row');
  },
);

export const STRUCTURE: Scenario[] = [
  STR_01,
  STR_02,
  STR_03,
  STR_04,
  STR_05,
  STR_06,
  STR_07,
  STR_08,
  STR_09,
  STR_10,
  STR_11,
  STR_12,
];
