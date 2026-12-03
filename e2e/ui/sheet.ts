import type { Page } from '@playwright/test';
import { SELECTORS } from './selectors';
import { baseUrl, type TargetName } from '../targets';
import { preparePage } from '../fixtures/context';
import {
  readActiveCell,
  readActiveHidden,
  readRawSheets,
  readSettled,
  type PageGlobals,
} from '../read/page';
import type { RawCell } from '../read/types';

export async function waitReady(page: Page, timeout = 60_000) {
  await page.locator(SELECTORS.grid).waitFor({ state: 'visible', timeout });
  await page
    .locator(SELECTORS.cellEditor)
    .waitFor({ state: 'attached', timeout });
  await page.waitForFunction(
    () => !!(window as unknown as PageGlobals).__dsheetRef?.current,
    null,
    { timeout },
  );
  await page.waitForFunction(
    () => !!(window as unknown as PageGlobals).ydocRef,
    null,
    { timeout },
  );
  await readSettled(page, 500);
}

export async function openNewSheet(
  page: Page,
  target: TargetName,
  opts: { store: boolean },
) {
  const query = opts.store ? '?store=1&selfCheckMs=2000' : '';
  await preparePage(page);
  await page.goto(`${baseUrl(target)}/${query}`, { waitUntil: 'load' });
  await page.waitForURL(/[?&]sheet=/, { timeout: 30_000 });
  await waitReady(page);
  return new URL(page.url()).searchParams.get('sheet')!;
}

export async function reloadReady(page: Page) {
  await page.reload({ waitUntil: 'load' });
  await waitReady(page);
}

export const parseRef = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  const c = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { r: Number(m[2]) - 1, c };
};

export async function focusGrid(page: Page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page
    .locator(SELECTORS.grid)
    .click({ position: { x: 40, y: 10 }, force: true });
}

export function arrowPresses(index: number, hidden: number[]) {
  if (hidden.includes(index))
    throw new Error(`row or column ${index} is hidden`);
  return index - hidden.filter((h) => h < index).length;
}

export async function gotoCell(page: Page, ref: string) {
  const { r, c } = parseRef(ref);
  const hidden = await readActiveHidden(page);
  const right = arrowPresses(c, hidden.cols);
  const down = arrowPresses(r, hidden.rows);
  await focusGrid(page);
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < right; i += 1) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < down; i += 1) await page.keyboard.press('ArrowDown');
}

export function holdsTyped(cell: RawCell, text: string, exact = true) {
  if (cell == null) return false;
  const obj = typeof cell === 'object' ? cell : { v: cell };
  if (text.startsWith('=')) return obj.f === text;
  const shown = obj.m == null ? '' : String(obj.m);
  const stored = obj.v == null ? '' : String(obj.v);
  return exact
    ? shown === text || stored === text
    : shown !== '' || stored !== '';
}

export async function typeAt(
  page: Page,
  ref: string,
  text: string,
  opts: { exact?: boolean; concurrent?: boolean } = {},
) {
  await gotoCell(page, ref);
  await page.keyboard.type(text, { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  if (opts.concurrent) return;
  const { r, c } = parseRef(ref);
  if (!holdsTyped(await readActiveCell(page, r, c), text, opts.exact ?? true))
    throw new Error(`typed ${text} into ${ref}, but the cell does not hold it`);
}

export async function applyCurrency(page: Page, ref: string, label: string) {
  await gotoCell(page, ref);
  await page.locator(SELECTORS.currencyButton).first().click();
  await page
    .locator(SELECTORS.currencySearch)
    .fill(label.replace(/ \(.*\)$/, ''));
  await page
    .getByRole('option', { name: new RegExp(label.replace(/[()]/g, '\\$&')) })
    .first()
    .click();
  const code = /\(([A-Z]+)\)$/.exec(label)?.[1] ?? label;
  const { r, c } = parseRef(ref);
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const cells = (await readRawSheets(page)).map((s) => s.data?.[r]?.[c]);
    if (
      cells.some(
        (cell) =>
          cell &&
          typeof cell === 'object' &&
          String(cell.m ?? '').endsWith(` ${code}`),
      )
    )
      return;
    await page.waitForTimeout(200);
  }
  throw new Error(`currency ${code} was not applied to ${ref}`);
}

export async function importXlsx(
  page: Page,
  file: string,
  location = 'Insert new sheet(s)',
) {
  await page.locator(SELECTORS.importMenu).first().click();
  await page.locator(SELECTORS.importXlsxInput).setInputFiles(file);
  await page.locator(SELECTORS.importLocation).click();
  await page.getByRole('option', { name: location, exact: true }).click();
  await page.locator(SELECTORS.importSubmit).click();
}

export async function openTab(page: Page, id: string) {
  await page.locator(SELECTORS.tabItem(id)).click();
  await readSettled(page, 400);
}

export async function exportFile(
  page: Page,
  kind: 'xlsx' | 'csv' | 'json',
  file: string,
) {
  await page.locator(SELECTORS.importMenu).first().click();
  const download = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator(`[data-testid="export-${kind}-button"]`).click();
  await (await download).saveAs(file);
  await page.keyboard.press('Escape');
}
