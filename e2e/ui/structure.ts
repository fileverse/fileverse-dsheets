import type { Locator, Page } from '@playwright/test';
import type { Axis } from '../parity/model';
import { gotoCell, parseRef } from './sheet';
import { menuItem } from './menus';
import { settleAfter } from './guard';
import { readSelection } from '../read/page';

// The entries of the cell menu: right-click on selected cells. With a range of
// cells selected, "Insert 3 rows above" and "Delete selected Row" act on every
// row the range touches, and "Insert 2 columns to the left" and "Delete
// selected Column" on every column. (The row and column header menus have the
// same entries, but only a click on the header gives the Delete entry, and a
// click cannot reach a row the grid has scrolled away from.)
export const dsheetInsertLabel = (axis: Axis, count: number): string =>
  axis === 'rows'
    ? `Insert ${count} rows above`
    : `Insert ${count} columns to the left`;

export const dsheetDeleteLabel = (axis: Axis): string =>
  axis === 'rows' ? 'Delete selected Row' : 'Delete selected Column';

// Select the first cell of the span, then add a row or column for each further
// one with Shift and an arrow, which scrolls to rows far down. A selection
// stops at the sheet's last row (84) or column (60).
async function selectSpan(page: Page, axis: Axis, at: string, count: number) {
  await gotoCell(page, axis === 'rows' ? `A${at}` : `${at}1`);
  for (let i = 1; i < count; i += 1)
    await page.keyboard.press(
      axis === 'rows' ? 'Shift+ArrowDown' : 'Shift+ArrowRight',
    );
}

type Box = { x: number; y: number; width: number; height: number };

// Where to right-click inside the selection: on its visible part, found from
// where the selection marker sits on screen, so that it is right however far
// the grid has scrolled and however much of the selection is out of sight.
export function clickPoint(sel: Box, area: Box): { x: number; y: number } {
  return {
    x: Math.max(sel.x, area.x) + Math.min(20, sel.width / 2),
    y: Math.max(sel.y, area.y) + Math.min(8, sel.height / 2),
  };
}

type Selection = { row: [number, number]; column: [number, number] } | null;

// Whether the grid's selection is exactly the rows or columns asked for: a
// right-click on the wrong cell would change it, and the wrong rows would be
// inserted or deleted without any error.
export function selectionIs(
  sel: Selection,
  axis: Axis,
  at: string,
  count: number,
): boolean {
  if (!sel) return false;
  if (axis === 'rows')
    return (
      sel.row[0] === Number(at) - 1 && sel.row[1] === Number(at) + count - 2
    );
  const first = parseRef(`${at}1`).c;
  return sel.column[0] === first && sel.column[1] === first + count - 1;
}

// The marker moves to the selection with a transition: read it once it stops.
async function stableBox(page: Page, marker: Locator): Promise<Box | null> {
  let last = await marker.boundingBox();
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(100);
    const next = await marker.boundingBox();
    if (JSON.stringify(next) === JSON.stringify(last)) return next;
    last = next;
  }
  return last;
}

async function openCellMenu(page: Page) {
  const sel = await stableBox(
    page,
    page.locator('.luckysheet-cell-selected').first(),
  );
  const area = await page.locator('.fortune-cell-area').boundingBox();
  if (!sel || !area) throw new Error('the selection is not on screen');
  const { x, y } = clickPoint(sel, area);
  await page.mouse.click(x, y, { button: 'right' });
}

export async function structureOp(
  page: Page,
  op: 'insert' | 'delete',
  axis: Axis,
  at: string,
  count: number,
) {
  await selectSpan(page, axis, at, count);
  const asked = `${axis} ${at} x${count}`;
  const got = (await readSelection(page)) as Selection;
  if (!selectionIs(got, axis, at, count))
    throw new Error(`selecting ${asked} gave ${JSON.stringify(got)}`);
  await openCellMenu(page);
  const after = (await readSelection(page)) as Selection;
  if (!selectionIs(after, axis, at, count))
    throw new Error(`the right-click moved the selection off ${asked}`);
  // A far or empty insert changes no cell a snapshot reads, so no change guard.
  await settleAfter(page, `${op} ${asked}`, () =>
    menuItem(
      page,
      op === 'insert'
        ? dsheetInsertLabel(axis, count)
        : dsheetDeleteLabel(axis),
    ),
  );
}
