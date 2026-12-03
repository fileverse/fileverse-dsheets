import { typeAt } from '../ui/sheet';
import { cellMenu, rowMenu } from '../ui/menus';
import { clickCell, dragMoveTo, home, selectRange } from '../ui/grid';
import { addTab, clickTab } from '../ui/tabs';
import {
  addCheckbox,
  addComment,
  addDropdown,
  addRule,
  createName,
  deleteRule,
  editRule,
} from '../ui/panels';
import { mustChange } from '../ui/edit';
import { column } from './structure';
import { scenario, type Scenario } from './model';

export const RULE_01 = scenario(
  'RULE-01',
  'Conditional formats created, edited, deleted, and shifted by an insert',
  async (page) => {
    await column(page, 'A', ['1', '2', '3', '4', '5', '6']);
    await column(page, 'B', ['1', '2', '3']);
    await addRule(page, 'A1:A6', 'Greater than', '3');
    await addRule(page, 'B1:B3', 'Less than', '2');
    await editRule(page, 'A1:A6', 0, '4');
    await deleteRule(page, 'B1:B3', 1);
    await rowMenu(page, 2, 'Insert 1 rows above');
  },
);

export const RULE_02 = scenario(
  'RULE-02',
  'Dropdowns from a range on the same tab and on another tab',
  async (page) => {
    await column(page, 'A', ['red', 'green', 'blue']);
    await addTab(page);
    await clickTab(page, 'Sheet2');
    await column(page, 'A', ['yes', 'no']);
    await clickTab(page, 'Sheet1');
    await addDropdown(page, 'C1:C3', ['A1:A3']);
    await addDropdown(page, 'D1', ['Sheet2!A1:A2']);
  },
);

export const RULE_03 = scenario(
  'RULE-03',
  'Comment markers through a row insert and a sort',
  async (page) => {
    await column(page, 'A', ['5', '3', '1', '4', '2']);
    await column(page, 'B', ['e', 'c', 'a', 'd', 'b']);
    await addComment(page, 'A2', 'three');
    await addComment(page, 'B4', 'four');
    await rowMenu(page, 1, 'Insert 1 rows above');
    await selectRange(page, 'A2:B6');
    await cellMenu(page, 'A2', 'Ascending sort');
  },
);

export const RULE_04 = scenario(
  'RULE-04',
  'Checkbox and list validation, and a checkbox ticked',
  async (page) => {
    await addCheckbox(page, 'B1:B3', 'yes', 'no');
    await addDropdown(page, 'C1', ['low', 'high']);
    await home(page);
    await mustChange(page, 'tick the checkbox in B1', () =>
      clickCell(page, 'B1'),
    );
  },
);

export const RULE_05 = scenario(
  'RULE-05',
  'A named range shifted by inserts and deletes, and its last row moved',
  async (page) => {
    await column(page, 'A', ['1', '2', '3']);
    await createName(page, 'Block', 'A1:A3');
    await typeAt(page, 'B1', '=SUM(Block)');
    await rowMenu(page, 2, 'Insert 1 rows above');
    await typeAt(page, 'A2', '10');
    await rowMenu(page, 1, 'Delete selected Row');
    await selectRange(page, 'A3');
    await dragMoveTo(page, 'A8');
  },
);

export const RULES: Scenario[] = [RULE_01, RULE_02, RULE_03, RULE_04, RULE_05];
