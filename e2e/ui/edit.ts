import type { Page } from '@playwright/test';
import { allowClipboard, pressPastePlain } from './clipboard';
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

// Ctrl or Cmd+Shift+V: the clipboard's plain text, without formats.
export const pasteValuesAt = (page: Page, range: string) =>
  mustChange(page, `paste values at ${range}`, async () => {
    await allowClipboard(page);
    await selectRange(page, range);
    await pressPastePlain(page);
    await page.waitForTimeout(600);
  });

// Into the open cell editor, as when a user pastes while typing.
export const pasteInEditor = (page: Page, ref: string) =>
  mustChange(page, `paste into the editor at ${ref}`, async () => {
    await gotoCell(page, ref);
    await page.keyboard.press('F2');
    await page
      .locator('#luckysheet-rich-text-editor')
      .waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('ControlOrMeta+V');
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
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

// The text the cell editor holds while a cell is being edited: what the user
// sees in edit mode, which can differ from the shown text.
export async function editText(page: Page, ref: string): Promise<string> {
  await gotoCell(page, ref);
  await page.keyboard.press('F2');
  const editor = page.locator('#luckysheet-rich-text-editor');
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  // dSheet adds a no-break space after a link so the caret can leave it
  // (data-no-link-anchor). It is not cell text, so it is not read.
  const text = await editor.evaluate((el) => {
    const anchors = Array.from(
      el.querySelectorAll<HTMLElement>('[data-no-link-anchor]'),
    );
    const shown = anchors.map((a) => a.style.display);
    anchors.forEach((a) => {
      a.style.display = 'none';
    });
    const out = (el as HTMLElement).innerText;
    anchors.forEach((a, i) => {
      a.style.display = shown[i];
    });
    return out;
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  return text;
}
