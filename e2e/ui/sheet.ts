import type { Page } from '@playwright/test';
import { SELECTORS } from './selectors';
import { baseUrl, type TargetName } from '../targets';
import { preparePage } from '../fixtures/context';
import {
  readActiveCell,
  readActiveHidden,
  readFocus,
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
  const query = opts.store ? '?store=1' : '';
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

const colLetter = (c: number) => {
  let n = c + 1;
  let out = '';
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

export function arrowPresses(index: number, hidden: number[]) {
  if (hidden.includes(index))
    throw new Error(`row or column ${index} is hidden`);
  return index - hidden.filter((h) => h < index).length;
}

type At = { r: number; c: number };

export function nudges(at: At, target: At): string[] {
  const repeat = (key: string, n: number) => Array<string>(n).fill(key);
  return [
    ...repeat('ArrowRight', Math.max(0, target.c - at.c)),
    ...repeat('ArrowLeft', Math.max(0, at.c - target.c)),
    ...repeat('ArrowDown', Math.max(0, target.r - at.r)),
    ...repeat('ArrowUp', Math.max(0, at.r - target.r)),
  ];
}

async function walk(
  page: Page,
  right: number,
  down: number,
  rightFirst: boolean,
) {
  await focusGrid(page);
  await page.keyboard.press('Control+Home');
  const across = async () => {
    for (let i = 0; i < right; i += 1) await page.keyboard.press('ArrowRight');
  };
  const downward = async () => {
    for (let i = 0; i < down; i += 1) await page.keyboard.press('ArrowDown');
  };
  if (rightFirst) {
    await across();
    await downward();
  } else {
    await downward();
    await across();
  }
}

export async function gotoCell(page: Page, ref: string) {
  const { r, c } = parseRef(ref);
  const hidden = await readActiveHidden(page);
  const right = arrowPresses(c, hidden.cols);
  const down = arrowPresses(r, hidden.rows);
  let at: { r: number; c: number } | null = null;
  for (const rightFirst of [true, false]) {
    await walk(page, right, down, rightFirst);
    at = await readFocus(page);
    if (!at || (at.r === r && at.c === c)) return;
  }
  for (let round = 0; round < 3; round += 1) {
    for (const key of nudges(at!, { r, c })) await page.keyboard.press(key);
    at = await readFocus(page);
    if (!at || (at.r === r && at.c === c)) return;
  }
  throw new Error(`moving to ${ref} landed on ${colLetter(at!.c)}${at!.r + 1}`);
}

export function holdsTyped(cell: RawCell, text: string, exact = true) {
  if (cell == null) return false;
  const obj = typeof cell === 'object' ? cell : { v: cell };
  if (text.startsWith('=')) return obj.f === text;
  const shown = obj.m == null ? '' : String(obj.m);
  const stored = obj.v == null ? '' : String(obj.v);
  // A typed link is rich text: no v or m, its text is in ct.s.
  const rich = (obj.ct?.s ?? []).map((part) => String(part.v ?? '')).join('');
  return exact
    ? shown === text || stored === text || rich === text
    : shown !== '' || stored !== '' || rich !== '';
}

// Playwright inserts a character no US keyboard has without a keydown, and the
// grid opens its editor on keydown, so a first £ or € would be lost.
export function splitFirstKey(text: string) {
  const first = [...text][0] ?? '';
  return first && first.charCodeAt(0) > 126
    ? { key: first, rest: text.slice(first.length) }
    : { key: null, rest: text };
}

// Sent as a keyboard with that key sends it: a keydown carrying the character.
export async function pressCharacter(page: Page, key: string) {
  const cdp = await page.context().newCDPSession(page);
  const event = { key, code: 'Digit3', windowsVirtualKeyCode: 51 };
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    text: key,
    ...event,
  });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await cdp.detach();
}

export async function typeAt(
  page: Page,
  ref: string,
  text: string,
  opts: { exact?: boolean; concurrent?: boolean } = {},
) {
  await gotoCell(page, ref);
  const { key, rest } = splitFirstKey(text);
  if (key) await pressCharacter(page, key);
  await page.keyboard.type(rest, { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  if (opts.concurrent) return;
  // A lone apostrophe is the quote prefix with nothing after it: Google keeps
  // no text, and nor does dSheet.
  if (text === "'") return;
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
