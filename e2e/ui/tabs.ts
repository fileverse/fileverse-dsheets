import type { Page } from '@playwright/test';
import { SELECTORS } from './selectors';
import { confirmDialog, exact } from './menus';
import { mustChange } from './guard';
import { readSettled } from '../read/page';

const tab = (page: Page, name: string) =>
  page.locator(`.fortune-sheettab-item[data-sheet-name="${name}"]`);

export const addTab = (page: Page) =>
  mustChange(page, 'add a tab', () => page.locator(SELECTORS.addTab).click());

export async function clickTab(page: Page, name: string) {
  await tab(page, name).click();
  await readSettled(page, 400);
}

export const renameTab = (page: Page, from: string, to: string) =>
  mustChange(page, `rename ${from} to ${to}`, async () => {
    await tab(page, from)
      .locator('[data-testid^="sheettab-item-para-"]')
      .first()
      .dblclick();
    const editable = page.locator(
      '[data-testid^="sheettab-item-para-editable-"]',
    );
    await editable.fill(to);
    await editable.press('Enter');
  });

async function chooseTabItem(page: Page, name: string, label: string) {
  await tab(page, name).click({ button: 'right' });
  await page
    .locator('.fortune-context-menu .luckysheet-cols-menuitem')
    .filter({ hasText: exact(label) })
    .first()
    .click();
}

export const tabMenu = (page: Page, name: string, label: string) =>
  mustChange(page, `${label} on tab ${name}`, () =>
    chooseTabItem(page, name, label),
  );

export const deleteTab = (page: Page, name: string) =>
  mustChange(page, `delete tab ${name}`, async () => {
    await chooseTabItem(page, name, 'Delete');
    await confirmDialog(page);
  });

export const unhideTab = (page: Page, name: string) =>
  mustChange(page, `unhide tab ${name}`, async () => {
    await page.locator('[data-testid="sheettab-icon-all-sheets"]').click();
    await page
      .locator('.fortune-sheet-list-item')
      .filter({ hasText: name })
      .locator('.fortune-sheet-hidden-button')
      .click();
  });
