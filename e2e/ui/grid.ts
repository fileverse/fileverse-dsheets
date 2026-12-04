import type { Page } from '@playwright/test';
import { focusGrid, gotoCell, parseRef } from './sheet';
import { mustChange } from './guard';
import {
  readActiveHidden,
  readColWidths,
  readRowHeights,
  readSelection,
} from '../read/page';
import { rowHeaderY } from '../collab/rows';

export const colCenterX = (widths: number[], col: number) =>
  widths.slice(0, col).reduce((x, w) => x + w + 1, 0) +
  Math.floor((widths[col] ?? 104) / 2);

export async function home(page: Page) {
  await focusGrid(page);
  await page.keyboard.press('Control+Home');
}

type Span = { row: [number, number]; column: [number, number] };

export const covers = (sel: Span | null, r: number | null, c: number | null) =>
  !!sel &&
  (r === null || (sel.row[0] <= r && r <= sel.row[1])) &&
  (c === null || (sel.column[0] <= c && c <= sel.column[1]));

const colName = (c: number): string =>
  c < 26
    ? String.fromCharCode(65 + c)
    : colName(Math.floor(c / 26) - 1) + colName(c % 26);

export function hiddenOnPath(
  r: number,
  c: number,
  hidden: { rows: number[]; cols: number[] },
) {
  const row = hidden.rows.filter((h) => h <= r).sort((x, y) => x - y)[0];
  if (row !== undefined) return `row ${row + 1} is hidden`;
  const col = hidden.cols.filter((h) => h <= c).sort((x, y) => x - y)[0];
  if (col !== undefined) return `column ${colName(col)} is hidden`;
  return undefined;
}

export async function expectSelected(
  page: Page,
  what: string,
  r: number | null,
  c: number | null,
) {
  if (!covers(await readSelection(page), r, c))
    throw new Error(`${what}: the selection does not cover it`);
}

export async function cellPoint(page: Page, ref: string) {
  const { r, c } = parseRef(ref);
  const hidden = hiddenOnPath(r, c, await readActiveHidden(page));
  if (hidden) throw new Error(`cannot click ${ref} with the mouse: ${hidden}`);
  const heights = await readRowHeights(page, r + 1);
  const widths = await readColWidths(page, c + 1);
  return { x: colCenterX(widths, c), y: rowHeaderY(heights, r + 1) };
}

export async function clickCell(
  page: Page,
  ref: string,
  opts: {
    button?: 'left' | 'right';
    modifiers?: ('Shift' | 'ControlOrMeta')[];
  } = {},
) {
  await page.locator('.fortune-cell-area').click({
    position: await cellPoint(page, ref),
    button: opts.button ?? 'left',
    modifiers: opts.modifiers,
  });
  const { r, c } = parseRef(ref);
  await expectSelected(page, `click on ${ref}`, r, c);
}

export async function selectRange(page: Page, range: string) {
  const [from, to = from] = range.split(':');
  await gotoCell(page, from);
  const a = parseRef(from);
  const b = parseRef(to);
  for (let i = 0; i < b.c - a.c; i += 1)
    await page.keyboard.press('Shift+ArrowRight');
  for (let i = 0; i < b.r - a.r; i += 1)
    await page.keyboard.press('Shift+ArrowDown');
}

async function dragTo(page: Page, selector: string, ref: string, dx = 0) {
  const handle = page.locator(selector).last();
  const box = await handle.boundingBox();
  const area = await page.locator('.fortune-cell-area').boundingBox();
  if (!box || !area) throw new Error(`${selector} not on screen`);
  const target = await cellPoint(page, ref);
  await page.mouse.move(box.x + (dx || box.width / 2), box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + target.x, area.y + target.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

export const dragFillTo = (page: Page, ref: string) =>
  mustChange(page, `fill to ${ref}`, () =>
    dragTo(page, '.luckysheet-cell-selected .luckysheet-cs-fillhandle', ref),
  );

export const dragMoveTo = (page: Page, ref: string) =>
  mustChange(page, `move to ${ref}`, () =>
    dragTo(page, '.luckysheet-cs-draghandle-bottom', ref, 10),
  );
