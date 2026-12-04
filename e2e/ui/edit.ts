import type { Page } from '@playwright/test';
import { selectRange } from './grid';
import { gotoCell } from './sheet';
import { mustChange } from './guard';
import { readRawSheets, readSnapshot } from '../read/page';

export { mustChange };

export const clearCells = (page: Page, range: string) =>
  mustChange(page, `clear ${range}`, async () => {
    await selectRange(page, range);
    await page.keyboard.press('Delete');
  });

export const fillSelection = (page: Page, range: string, text: string) =>
  mustChange(page, `fill ${range} with ${text}`, async () => {
    await selectRange(page, range);
    await page.keyboard.type(text, { delay: 30 });
    await page.keyboard.press('ControlOrMeta+Enter');
  });

export async function copySelection(page: Page, range: string) {
  await selectRange(page, range);
  await page.keyboard.press('ControlOrMeta+C');
  await page.waitForTimeout(300);
}

export async function cutSelection(page: Page, range: string) {
  await selectRange(page, range);
  await page.keyboard.press('ControlOrMeta+X');
  await page.waitForTimeout(300);
}

export const pasteAt = (page: Page, range: string) =>
  mustChange(page, `paste at ${range}`, async () => {
    await selectRange(page, range);
    await page.keyboard.press('ControlOrMeta+V');
  });

export async function waitForCell(
  page: Page,
  tab: string,
  ref: string,
  text: string,
  timeoutMs = 20_000,
) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const t = (await readSnapshot(page)).tabs.find((x) => x.name === tab);
    if (t?.cells[ref]?.text === text) return;
    await page.waitForTimeout(300);
  }
  throw new Error(`${tab}!${ref} never showed ${text}`);
}

export async function rowCount(page: Page, tab = 'Sheet1') {
  const sheet = (await readRawSheets(page)).find((s) => s.name === tab);
  return sheet?.data?.length ?? 0;
}

export async function addRowsAtBottom(page: Page) {
  const before = await rowCount(page);
  await page
    .locator('#luckysheet-bottom-controll-row')
    .scrollIntoViewIfNeeded();
  await page.locator('.fortune-add-row-button').first().click();
  const until = Date.now() + 5000;
  while ((await rowCount(page)) <= before) {
    if (Date.now() > until) throw new Error('no rows were added at the bottom');
    await page.waitForTimeout(200);
  }
  await gotoCell(page, 'A1');
}
