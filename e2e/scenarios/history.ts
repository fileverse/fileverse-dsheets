import { typeAt } from '../ui/sheet';
import { cellMenu, colMenu, rowMenu } from '../ui/menus';
import { selectRange } from '../ui/grid';
import { addTab, clickTab, deleteTab } from '../ui/tabs';
import { copySelection, pasteAt } from '../ui/edit';
import { redo, undo } from '../ui/toolbar';
import { checkpoint } from './checkpoint';
import { column, row } from './structure';
import { scenario, type Scenario, type Steps } from './model';
import type { CellExpectation, LegName } from '../report/verdict';

const undoRedo =
  (label: string, act: Steps): Steps =>
  async (page) => {
    await act(page);
    await checkpoint(page, `${label}-done`);
    await undo(page);
    await checkpoint(page, `${label}-undone`);
    await redo(page);
  };

export const HIST_01 = scenario(
  'HIST-01',
  'Undo and redo of typing',
  async (page) => {
    await typeAt(page, 'A1', 'one');
    await undoRedo('typing', (p) => typeAt(p, 'A1', 'two'))(page);
  },
);

export const HIST_02 = scenario(
  'HIST-02',
  'Undo and redo of a row insert',
  async (page) => {
    await column(page, 'A', ['1', '2', '3']);
    await typeAt(page, 'B1', '=SUM(A1:A3)');
    await undoRedo('insert', (p) => rowMenu(p, 2, 'Insert 1 rows above'))(page);
  },
);

export const HIST_03 = scenario(
  'HIST-03',
  'Undo and redo of a column delete',
  async (page) => {
    await row(page, 1, ['1', '2', '3']);
    await typeAt(page, 'D1', '=SUM(A1:C1)');
    await undoRedo('delete', (p) => colMenu(p, 'B', 'Delete selected Column'))(
      page,
    );
  },
);

export const HIST_04 = scenario(
  'HIST-04',
  'Undo and redo of a sort',
  async (page) => {
    await column(page, 'A', ['3', '1', '4', '2']);
    await column(page, 'B', ['=A1*2', '=A2*2', '=A3*2', '=A4*2']);
    await undoRedo('sort', async (p) => {
      await selectRange(p, 'A1:B4');
      await cellMenu(p, 'A1', 'Ascending sort');
    })(page);
  },
);

export const HIST_05 = scenario(
  'HIST-05',
  'Undo and redo of a paste',
  async (page) => {
    await typeAt(page, 'A1', '5');
    await typeAt(page, 'A2', '=A1+1');
    await undoRedo('paste', async (p) => {
      await copySelection(p, 'A1:A2');
      await pasteAt(p, 'C3');
    })(page);
  },
);

// A reference to a deleted tab shows #REF! in the store; v1 keeps the old text and value.
const refAfterTabDelete = (
  leg: LegName,
  checkpoint?: string,
): CellExpectation[] => [
  {
    leg,
    tab: 'Sheet1',
    cell: 'A1',
    field: 'text',
    left: '5',
    right: '#REF!',
    checkpoint,
  },
  {
    leg,
    tab: 'Sheet1',
    cell: 'A1',
    field: 'formula',
    left: '=Sheet2!A1',
    right: '=#REF!',
    checkpoint,
  },
  {
    leg,
    tab: 'Sheet1',
    cell: 'A1',
    field: 'value',
    left: 5,
    right: '#REF!',
    checkpoint,
  },
];

export const HIST_06 = scenario(
  'HIST-06',
  'Undo and redo of a tab delete with a formula naming it',
  async (page) => {
    await addTab(page);
    await clickTab(page, 'Sheet2');
    await typeAt(page, 'A1', '5');
    await clickTab(page, 'Sheet1');
    await typeAt(page, 'A1', '=Sheet2!A1');
    await undoRedo('tab', (p) => deleteTab(p, 'Sheet2'))(page);
  },
  {
    intended: [
      ...refAfterTabDelete('store-on'),
      ...refAfterTabDelete('store-on', 'tab-done'),
      ...refAfterTabDelete('store-on', 'export'),
      ...refAfterTabDelete('two-windows'),
      ...refAfterTabDelete('two-windows', 'tab-done'),
    ],
  },
);

export const HISTORY: Scenario[] = [
  HIST_01,
  HIST_02,
  HIST_03,
  HIST_04,
  HIST_05,
  HIST_06,
];
