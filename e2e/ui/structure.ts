import type { Locator, Page } from '@playwright/test';
import {
  cellPicks,
  headerPicks,
  type Axis,
  type PickedAction,
  type PickedBlock,
} from '../parity/model';
import { shortcutRowDeleteEntry } from '../gsheets/structure-labels';
import { gotoCell, parseRef } from './sheet';
import { cellPoint, home } from './grid';
import { rowHeaderY } from './rows';
import { SELECTORS } from './selectors';
import { readRowHeights, readSelection, type PageGlobals } from '../read/page';
import { confirmDialog, menuItem } from './menus';
import { settleAfter } from './guard';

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

// One selection for each picked block, and no others.
export function blocksSelected(
  sels: Selection[] | null,
  blocks: PickedBlock[],
): boolean {
  if (sels?.length !== blocks.length) return false;
  return blocks.every((b, i) => selectionIs(sels[i], 'rows', b.at, b.count));
}

const readSelections = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as PageGlobals).__dsheetRef?.current?.getSelection() ??
      null,
  ) as Promise<Selection[] | null>;

// The picks are selected, in order, one selection each.
export function cellsSelected(
  sels: Selection[] | null,
  cells: string[],
): boolean {
  if (sels?.length !== cells.length) return false;
  return cellPicks(cells).every(({ from, to }, i) => {
    const a = parseRef(from);
    const b = parseRef(to);
    const sel = sels[i];
    return (
      sel?.row[0] === a.r &&
      sel.row[1] === b.r &&
      sel.column[0] === a.c &&
      sel.column[1] === b.c
    );
  });
}

// Make the picks, delete the rows by the gesture asked for. dSheet may refuse
// (it shows an alert): that is closed, and the rows left are the finding.
export async function deletePicked(page: Page, action: PickedAction) {
  await home(page);
  const { rows, cells, via } = action;
  const header = page.locator(SELECTORS.rowHeader);
  const area = page.locator('.fortune-cell-area');
  const place = async (pick: number | string) => {
    const target = typeof pick === 'number' ? header : area;
    const box = await target.boundingBox();
    const at =
      typeof pick === 'number'
        ? { x: 10, y: rowHeaderY(await readRowHeights(page, pick), pick) }
        : await cellPoint(page, pick);
    if (!box || at.y > box.height)
      throw new Error(`${pick} is not on screen to be picked`);
    return { target, at, x: box.x + at.x, y: box.y + at.y };
  };
  const picks = rows ? headerPicks(rows) : cellPicks(cells!);
  for (const { from, to, add } of picks) {
    const start = await place(from);
    const end = await place(to);
    if (add) await page.keyboard.down('ControlOrMeta');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    // dSheet's row headers have no drag: there a block ends with Shift-click.
    if (rows && to !== from)
      await header.click({ position: end.at, modifiers: ['Shift'] });
    if (add) await page.keyboard.up('ControlOrMeta');
  }
  const asked = `${rows ? 'rows' : 'cells'} ${JSON.stringify(rows ?? cells)}`;
  const picked = async (when: string) => {
    const got = await readSelections(page);
    const ok = rows ? blocksSelected(got, rows) : cellsSelected(got, cells!);
    if (!ok) throw new Error(`${when} ${asked} gave ${JSON.stringify(got)}`);
  };
  await picked('picking');
  await settleAfter(page, `delete ${asked} by ${via}`, async () => {
    if (via === 'shortcut') {
      await page.keyboard.press('ControlOrMeta+Alt+Minus');
      // Row headers delete at once; cells open a menu to choose from.
      const entry = page
        .locator('.fortune-context-menu .context-item')
        .filter({ hasText: shortcutRowDeleteEntry })
        .first();
      const opened = await entry
        .waitFor({ state: 'visible', timeout: 1500 })
        .then(() => true)
        .catch(() => false);
      if (opened) await entry.click();
      else if (cells) throw new Error('the delete shortcut opened no menu');
    } else {
      // the last pick, as on Google: its row header, or its first cell
      const last = await place(picks[picks.length - 1].from);
      await last.target.click({ button: 'right', position: last.at });
      await picked('the right-click moved the selection off');
      await menuItem(page, dsheetDeleteLabel('rows'));
    }
    await confirmDialog(page);
  });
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
