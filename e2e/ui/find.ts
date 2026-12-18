import type { Page } from '@playwright/test';
import { openCellMenu } from './menus';
import { selectRange } from './grid';

export type FindOptions = {
  matchCase?: boolean;
  entireCell?: boolean;
  formulas?: boolean;
};

const DIALOG = '.fortune-search-replace';
const OPTION_ID = {
  matchCase: 'caseCheck',
  entireCell: 'wordCheck',
  formulas: 'formulaCheck',
} as const;

// Find and replace > replace all, in a specific range, through the cell menu.
export async function replaceAll(
  page: Page,
  range: string,
  find: string,
  replace: string,
  opts: FindOptions = {},
) {
  await selectRange(page, range);
  // the first cell of the selection, so the menu keeps the selection
  await openCellMenu(page, range.split(':')[0], 'Find and Replace');
  const dlg = page.locator(DIALOG);
  await dlg.waitFor({ state: 'visible' });
  await dlg.locator('#searchInput input').fill(find);
  await dlg.locator('#replaceInput input').fill(replace);
  await dlg.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Specific range' }).click();
  const rangeBox = dlg.locator('input[placeholder="e.g. A1:D10"]');
  await rangeBox.fill(range);
  for (const [key, id] of Object.entries(OPTION_ID)) {
    const box = dlg.locator(`#${id} input[type="checkbox"]`);
    const want = !!opts[key as keyof FindOptions];
    if ((await box.isChecked()) !== want) await box.setChecked(want);
  }
  await dlg.locator('#replaceAllBtn').click();
  await page.waitForTimeout(500);
  await dlg.locator('.fortune-search-replace-header button').click();
  await page.waitForTimeout(300);
}
