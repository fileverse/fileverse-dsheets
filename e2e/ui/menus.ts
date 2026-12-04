import type { Page } from '@playwright/test';
import { SELECTORS } from './selectors';
import { clickCell, colCenterX, expectSelected, home } from './grid';
import { focusGrid, parseRef } from './sheet';
import { mustChange } from './guard';
import { readColWidths, readRowHeights } from '../read/page';
import { rowHeaderY } from '../collab/rows';

export const exact = (label: string) =>
  new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);

export async function menuItem(page: Page, label: string) {
  await page
    .locator('.fortune-context-menu .context-item')
    .filter({ hasText: exact(label) })
    .first()
    .click();
  await page.waitForTimeout(300);
}

export async function subMenuItem(page: Page, parent: string, child: string) {
  await page
    .locator('.fortune-context-menu .context-item')
    .filter({ hasText: exact(parent) })
    .first()
    .hover();
  await page
    .locator('.fortune-toolbar-select .context-item')
    .filter({ hasText: exact(child) })
    .first()
    .click();
  await page.waitForTimeout(300);
}

export async function openCellMenu(
  page: Page,
  ref: string,
  label: string,
  child?: string,
) {
  await clickCell(page, ref, { button: 'right' });
  if (child) await subMenuItem(page, label, child);
  else await menuItem(page, label);
}

export const cellMenu = (
  page: Page,
  ref: string,
  label: string,
  child?: string,
) =>
  mustChange(page, `${child ?? label} at ${ref}`, () =>
    openCellMenu(page, ref, label, child),
  );

export async function openRowMenu(page: Page, row: number, label: string) {
  await home(page);
  const heights = await readRowHeights(page, row);
  await page.locator(SELECTORS.rowHeader).click({
    button: 'right',
    position: { x: 10, y: rowHeaderY(heights, row) },
  });
  await expectSelected(page, `right-click on row ${row}`, row - 1, null);
  await menuItem(page, label);
}

export const rowMenu = (page: Page, row: number, label: string) =>
  mustChange(page, `${label} on row ${row}`, async () => {
    await openRowMenu(page, row, label);
    await focusGrid(page);
  });

export async function openColMenu(page: Page, col: string, label: string) {
  await home(page);
  const { c } = parseRef(`${col}1`);
  const widths = await readColWidths(page, c + 1);
  await page.locator('.fortune-col-header').click({
    button: 'right',
    position: { x: colCenterX(widths, c), y: 12 },
  });
  await expectSelected(page, `right-click on column ${col}`, null, c);
  await menuItem(page, label);
}

export const colMenu = (page: Page, col: string, label: string) =>
  mustChange(page, `${label} on column ${col}`, async () => {
    await openColMenu(page, col, label);
    await focusGrid(page);
  });

export async function confirmDialog(page: Page) {
  const ok = page.locator('[data-testid="dialog-cta-confirm"]');
  if (
    await ok
      .waitFor({ state: 'visible', timeout: 1500 })
      .then(() => true)
      .catch(() => false)
  )
    await ok.click();
}

async function resize(
  page: Page,
  what: string,
  open: () => Promise<void>,
  px: number,
) {
  await open();
  await page
    .locator('[data-testid="dialog"] input[placeholder="Number"]')
    .fill(String(px));
  await mustChange(page, what, () =>
    page.getByRole('button', { name: 'Ok', exact: true }).click(),
  );
  await focusGrid(page);
}

export const resizeRow = (page: Page, row: number, px: number) =>
  resize(
    page,
    `row ${row} height ${px}`,
    () => openRowMenu(page, row, 'Resize row height'),
    px,
  );

export const resizeCol = (page: Page, col: string, px: number) =>
  resize(
    page,
    `column ${col} width ${px}`,
    () => openColMenu(page, col, 'Resize column width'),
    px,
  );
