import type { Page } from '@playwright/test';
import { sortColumn, type SortDir } from '../gsheets/sort-labels';
import { selectRange } from './grid';

// The toolbar's "Sort Range" entry. The column is the one the selection starts
// in, which is where Google sorts too. Sorting already sorted data changes
// nothing, so there is no change guard: the comparison decides.
export const dsheetSortLabel = (range: string, dir: SortDir): string =>
  `Sort Range by Column ${sortColumn(range)} (${dir === 'asc' ? 'A to Z' : 'Z to A'})`;

export async function sortRange(page: Page, range: string, dir: SortDir) {
  await selectRange(page, range);
  await page.locator('[data-testid="toolbar-combo-sort"]').click();
  await page
    .locator('.fortune-toolbar-sort-root')
    .getByText('Sort Range', { exact: true })
    .hover();
  await page
    .locator('.fortune-toolbar-sort-submenu')
    .getByText(dsheetSortLabel(range, dir), { exact: true })
    .click();
  await page.waitForTimeout(500);
}
