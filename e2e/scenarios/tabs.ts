import type { Page } from '@playwright/test';
import { typeAt } from '../ui/sheet';
import {
  addTab,
  clickTab,
  deleteTab,
  renameTab,
  tabMenu,
  unhideTab,
} from '../ui/tabs';
import { selectRange } from '../ui/grid';
import { toolbarToggle } from '../ui/toolbar';
import { waitForCell } from '../ui/edit';
import { scenario, type Scenario } from './model';

const tabs = async (page: Page, count: number) => {
  for (let i = 2; i <= count; i += 1) {
    await addTab(page);
    await clickTab(page, `Sheet${i}`);
    await typeAt(page, 'A1', String(i * 10));
  }
  await clickTab(page, 'Sheet1');
};

export const TAB_01 = scenario(
  'TAB-01',
  'Add a tab and type straight away',
  async (page) => {
    await typeAt(page, 'A1', 'one');
    await addTab(page);
    await typeAt(page, 'B1', 'after add');
    await clickTab(page, 'Sheet2');
    await typeAt(page, 'A1', 'two');
  },
);

export const TAB_02 = scenario(
  'TAB-02',
  'Rename tabs to names that need quoting, and refer to them',
  async (page) => {
    await tabs(page, 4);
    await renameTab(page, 'Sheet2', "It's");
    await renameTab(page, 'Sheet3', 'Q-1');
    await renameTab(page, 'Sheet4', '2026');
    await renameTab(page, 'Sheet1', 'Résumé');
    await typeAt(page, 'B1', "='It''s'!A1");
    await typeAt(page, 'B2', "='Q-1'!A1");
    await typeAt(page, 'B3', "='2026'!A1", { concurrent: true });
    await waitForCell(page, 'Résumé', 'B3', '40');
    await typeAt(page, 'B4', '=B1+B2+B3');
  },
);

export const TAB_03 = scenario(
  'TAB-03',
  'Delete a tab between two others',
  async (page) => {
    await tabs(page, 3);
    await typeAt(page, 'A1', '=Sheet3!A1+1');
    await deleteTab(page, 'Sheet2');
  },
);

export const TAB_04 = scenario(
  'TAB-04',
  'Reorder tabs from the tab menu',
  async (page) => {
    await tabs(page, 3);
    await tabMenu(page, 'Sheet1', 'Move right');
    await tabMenu(page, 'Sheet1', 'Move right');
    await tabMenu(page, 'Sheet3', 'Move left');
  },
);

export const TAB_05 = scenario(
  'TAB-05',
  'Hide two tabs and unhide one',
  async (page) => {
    await tabs(page, 3);
    await tabMenu(page, 'Sheet2', 'Hide');
    await tabMenu(page, 'Sheet3', 'Hide');
    await unhideTab(page, 'Sheet2');
  },
);

export const TAB_06 = scenario(
  'TAB-06',
  'Duplicate a tab with values, formulas and formats',
  async (page) => {
    await typeAt(page, 'A1', '4');
    await typeAt(page, 'A2', '=A1*2');
    await selectRange(page, 'A1');
    await toolbarToggle(page, 'bold');
    await tabMenu(page, 'Sheet1', 'Duplicate');
  },
);

export const TABS: Scenario[] = [
  TAB_01,
  TAB_02,
  TAB_03,
  TAB_04,
  TAB_05,
  TAB_06,
];
