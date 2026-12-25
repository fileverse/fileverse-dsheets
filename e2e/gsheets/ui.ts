import type { Locator, Page } from '@playwright/test';
import { pressPastePlain } from '../ui/clipboard';
import { pressCharacter, splitFirstKey } from '../ui/sheet';
import {
  cellPicks,
  headerPicks,
  lastPickRef,
  structureRange,
  type Axis,
  type FormatKind,
  type PasteMode,
  type PickedAction,
} from '../parity/model';
import {
  googleDeleteLabel,
  googleInsertLabel,
  googleRowDeleteEntry,
  shortcutRowDeleteEntry,
} from './structure-labels';
import { googleSortLabel, type SortDir } from './sort-labels';

// Every Google Sheets selector lives in this file, so a toolbar change in
// Google is fixed in one place. The probe in probe.gsheets.spec.ts checks them.
const SEL = {
  nameBox: 'input#t-name-box',
  percent: '[aria-label="Format as percent"]',
  currency: '[aria-label="Format as currency"]',
  decimalMore: '[aria-label="Increase decimal places"]',
  decimalLess: '[aria-label="Decrease decimal places"]',
  moreFormats: '[aria-label="More formats"]',
  menuItem: '.goog-menuitem',
  autofillHandle: '.autofill-handle',
  cellEditor: '.cell-input',
  wrapMenu: '[aria-label="Text wrapping"]',
  sideSheetClose: 'button[aria-label="Close side sheet"]',
};

export type GFormat = FormatKind;

// "Format > Number" entries. The sample text after the name tells apart Date
// from Date time and Number from Percent.
export const MENU: Partial<Record<GFormat, RegExp>> = {
  number: /^\s*Number\s*\d/,
  plain: /^\s*Plain text\s*$/,
  date: /^\s*Date\s*\d/,
  scientific: /^\s*Scientific\s*\d/,
  accounting: /^\s*Accounting/,
  financial: /^\s*Financial/,
  'currency-rounded': /^\s*Currency rounded/,
  time: /^\s*Time\s*\d/,
  'date-time': /^\s*Date time\s*\d/,
  duration: /^\s*Duration\s*\d/,
  custom: /^\s*Custom number format/,
};

// "Edit > Paste special" entries.
export const PASTE_SPECIAL: Partial<Record<PasteMode, RegExp>> = {
  format: /^\s*Format only/,
  formula: /^\s*Formula only/,
  transpose: /^\s*Transposed/,
  'column-widths': /^\s*Column width only/,
};

// Default grid size at 100% zoom, used to drag the fill handle.
const CELL = { width: 100, height: 21 };

async function dismissOverlays(page: Page) {
  for (let i = 0; i < 4; i += 1) {
    const gotIt = page
      .getByRole('dialog')
      .getByRole('button', { name: 'Got it' });
    if (!(await gotIt.isVisible().catch(() => false))) break;
    await gotIt.click();
    await page.waitForTimeout(300);
  }
  const close = page.locator(SEL.sideSheetClose).first();
  if (await close.isVisible().catch(() => false)) {
    await close.click();
    await page.waitForTimeout(300);
  }
}

export async function openGoogleSheet(page: Page, id: string) {
  // Below about 1000px wide Google folds the toolbar away.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`https://docs.google.com/spreadsheets/d/${id}/edit`, {
    waitUntil: 'domcontentloaded',
  });
  await page.locator(SEL.nameBox).waitFor({ timeout: 60_000 });
  await page.locator(SEL.percent).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await dismissOverlays(page);
}

// Select a cell or a range through the Name Box. Focus returns to the grid.
export async function gotoCellG(page: Page, ref: string) {
  const box = page.locator(SEL.nameBox);
  await box.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(ref);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}

// Playwright inserts a character no US keyboard has without a keydown, and
// Google's grid opens its editor on keydown, so a leading é, emoji or CJK
// character would be dropped. The dSheet driver splits it off the same way.
export const keySplit = splitFirstKey;

export async function typeAtG(page: Page, ref: string, text: string) {
  await gotoCellG(page, ref);
  const { key, rest } = keySplit(text);
  if (key) await pressCharacter(page, key);
  await page.keyboard.type(rest, { delay: 20 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
}

async function chooseNumberFormatG(page: Page, kind: GFormat) {
  await page.locator('#docs-format-menu').click();
  // :visible, because the toolbar's "More formats" menu keeps a hidden
  // "Number 1,000.12" item in the page once it has been opened.
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: /^\s*Number/ })
    .first()
    .hover();
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: MENU[kind] })
    .first()
    .click();
}

export async function applyFormatG(
  page: Page,
  range: string,
  kind: GFormat,
  pattern?: string,
) {
  await gotoCellG(page, range);
  if (kind === 'custom') {
    await chooseNumberFormatG(page, kind);
    const dialog = page.getByRole('dialog');
    await dialog
      .locator('input[aria-label="Custom number format"]')
      .fill(pattern!);
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await page.waitForTimeout(400);
    return;
  }
  if (kind === 'clear-format') {
    await page.keyboard.press('ControlOrMeta+\\');
  } else if (kind === 'percent') await page.locator(SEL.percent).click();
  else if (kind === 'currency') await page.locator(SEL.currency).click();
  else if (kind === 'decimal+') await page.locator(SEL.decimalMore).click();
  else if (kind === 'decimal-') await page.locator(SEL.decimalLess).click();
  else if (kind === 'number' || kind === 'plain' || kind === 'date') {
    await page.locator(SEL.moreFormats).click();
    await page
      .locator(`${SEL.menuItem}:visible`)
      .filter({ hasText: MENU[kind] })
      .first()
      .click();
  } else await chooseNumberFormatG(page, kind);
  await page.waitForTimeout(400);
}

// The sheet's own history, as a user steps through it.
export async function historyG(
  page: Page,
  which: 'undo' | 'redo',
  times: number,
) {
  for (let i = 0; i < times; i += 1) {
    await page.keyboard.press(
      which === 'undo' ? 'ControlOrMeta+Z' : 'ControlOrMeta+Y',
    );
    await page.waitForTimeout(300);
  }
}

export async function wrapG(page: Page, range: string, mode: 'wrap' | 'clip') {
  await gotoCellG(page, range);
  await page.locator(SEL.wrapMenu).first().click();
  const name = mode === 'wrap' ? 'Wrap' : 'Clip';
  await page.locator(`[aria-label="${name}"]:visible`).first().click();
  await page.waitForTimeout(400);
}

// Drag the fill handle of the current selection down or across to a cell.
// Assumes default row heights and column widths, as wave 1 cases keep them.
export async function fillG(page: Page, from: string, to: string) {
  await gotoCellG(page, from);
  const handle = page.locator(SEL.autofillHandle).first();
  const box = await handle.boundingBox();
  if (!box) throw new Error('the fill handle is not on screen');
  const last = refOf(from.split(':')[1] ?? from);
  const target = refOf(to);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(
    x + (target.c - last.c) * CELL.width,
    y + (target.r - last.r) * CELL.height,
    { steps: 10 },
  );
  await page.mouse.up();
  await page.waitForTimeout(400);
}

// Drag a selection by its bottom border, found from the fill handle at its
// corner. One column wide, default sizes, as fillG assumes.
export async function moveG(page: Page, from: string, to: string) {
  await gotoCellG(page, from);
  const box = await page.locator(SEL.autofillHandle).first().boundingBox();
  if (!box) throw new Error('the fill handle is not on screen');
  const first = refOf(from.split(':')[0]);
  const target = refOf(to);
  const x = box.x + box.width / 2 - CELL.width / 2;
  const y = box.y + box.height / 2;
  // Google adds the draggable cover only once the border line is hovered.
  await page.mouse.move(x, y - 2);
  await page.waitForTimeout(300);
  await page.mouse.move(x, y - 1);
  await page.waitForTimeout(300);
  await page.mouse.down();
  await page.mouse.move(
    x + (target.c - first.c) * CELL.width,
    y + (target.r - first.r) * CELL.height,
    { steps: 10 },
  );
  await page.mouse.up();
  await page.waitForTimeout(400);
}

export async function clearG(page: Page, range: string) {
  await gotoCellG(page, range);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(400);
}

function refOf(ref: string) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Not a cell: ${ref}`);
  const c = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { r: Number(m[2]) - 1, c };
}

export async function copyG(page: Page, range: string) {
  await gotoCellG(page, range);
  await page.keyboard.press('ControlOrMeta+C');
  await page.waitForTimeout(400);
}

export async function pasteG(
  page: Page,
  at: string,
  mode: PasteMode = 'normal',
) {
  await gotoCellG(page, at);
  if (mode in PASTE_SPECIAL) {
    await page.locator('#docs-edit-menu').click();
    await page
      .locator(SEL.menuItem)
      .filter({ hasText: /Paste special/ })
      .first()
      .hover();
    await page
      .locator(`${SEL.menuItem}:visible`)
      .filter({ hasText: PASTE_SPECIAL[mode] })
      .first()
      .click();
    await page.waitForTimeout(600);
    return;
  }
  if (mode === 'edit') await page.keyboard.press('F2');
  if (mode === 'values') await pressPastePlain(page);
  else await page.keyboard.press('ControlOrMeta+V');
  await page.waitForTimeout(600);
  if (mode === 'edit') {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  }
}

// Google's editor is contenteditable: it reports a trailing newline, and an
// empty editor holds a U+FEFF placeholder. Neither is cell content.
export function editorText(raw: string): string {
  return raw.replace(/\n$/, '').replace(/^\uFEFF$/, '');
}

// What the cell editor holds in edit mode, which can differ from the shown text.
export async function editTextG(page: Page, ref: string): Promise<string> {
  await gotoCellG(page, ref);
  await page.keyboard.press('F2');
  const editor = page.locator(SEL.cellEditor).first();
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  const text = editorText(await editor.innerText());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return text;
}

// "Data > Sort range > Sort range by column X": sorts the whole selection by
// the column it starts in, with no header row.
export async function sortG(page: Page, range: string, dir: SortDir) {
  await gotoCellG(page, range);
  await page
    .locator('.menu-button')
    .filter({ hasText: /^Data$/ })
    .click();
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: /^\s*Sort range/ })
    .first()
    .hover();
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: googleSortLabel(range, dir) })
    .first()
    .click();
  await page.waitForTimeout(600);
}

// Select whole rows or columns through the Name Box, then "Insert > Rows" (or
// "Columns") or "Edit > Delete". Google names the entries after the selection.
export async function structureG(
  page: Page,
  op: 'insert' | 'delete',
  axis: Axis,
  at: string,
  count: number,
) {
  await gotoCellG(page, structureRange(axis, at, count));
  const top = op === 'insert' ? 'Insert' : 'Edit';
  await page
    .locator('.menu-button')
    .filter({ hasText: new RegExp(`^${top}$`) })
    .click();
  const parent =
    op === 'insert' ? (axis === 'rows' ? 'Rows' : 'Columns') : 'Delete';
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: new RegExp(`^\\s*${parent}`) })
    .first()
    .hover();
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({
      hasText:
        op === 'insert'
          ? googleInsertLabel(axis, count)
          : googleDeleteLabel(axis, at, count),
    })
    .first()
    .click();
  await page.waitForTimeout(600);
}

// Make the picks, delete the rows by the gesture asked for. Google draws the
// grid and headers on a canvas, so each place is taken from the fill handle of
// a cell; the row header is left of column A.
export async function deletePickedG(page: Page, action: PickedAction) {
  const { rows, cells, via } = action;
  const picks = rows ? headerPicks(rows) : cellPicks(cells!);
  // A paste of the fixture can still be landing: it takes the selection with it.
  await page.waitForTimeout(2000);
  const points = new Map<number | string, { x: number; y: number }>();
  for (const pick of picks.flatMap((p) => [p.from, p.to])) {
    await gotoCellG(page, typeof pick === 'number' ? `A${pick}` : pick);
    const box = await page.locator(SEL.autofillHandle).first().boundingBox();
    if (!box) throw new Error(`${pick} is not on screen to be picked`);
    const x = box.x + box.width / 2 - CELL.width / 2;
    points.set(pick, {
      x: typeof pick === 'number' ? x - CELL.width / 2 - 20 : x,
      y: box.y + box.height / 2 - CELL.height / 2,
    });
  }
  // back to the top, where every place was measured if none scrolled the grid
  await gotoCellG(page, 'A1');
  for (const { from, to, add } of picks) {
    const start = points.get(from)!;
    const end = points.get(to)!;
    if (add) await page.keyboard.down('ControlOrMeta');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    if (add) await page.keyboard.up('ControlOrMeta');
  }
  // Google tells nothing else about its selection, so a lost pick stops here
  // rather than delete some other rows.
  const got = await page.locator(SEL.nameBox).inputValue();
  if (got !== lastPickRef(action))
    throw new Error(`picking ${lastPickRef(action)} selected ${got}`);
  const entries = page.locator(`${SEL.menuItem}:visible`);
  const shown = (entry: Locator) =>
    entry
      .waitFor({ state: 'visible', timeout: 2000 })
      .then(() => true)
      .catch(() => false);
  if (via === 'shortcut') {
    await page.keyboard.press('ControlOrMeta+Alt+Minus');
    // Row headers delete at once; cells open a menu to choose from, which
    // names the first pick only.
    const entry = entries.filter({ hasText: shortcutRowDeleteEntry }).first();
    if (await shown(entry)) await entry.click();
    else if (cells) throw new Error('the delete shortcut opened no menu');
  } else {
    // On the last pick: a right-click on an earlier one drops the others.
    const at = points.get(picks[picks.length - 1].from)!;
    await page.mouse.click(at.x, at.y, { button: 'right' });
    // the menu is up (the header menu lists no Copy among these items)
    await entries.first().waitFor();
    const entry = entries
      .filter({ hasText: googleRowDeleteEntry(picks.length) })
      .first();
    if (await shown(entry)) await entry.click();
    // With separate cells picked Google's cell menu has no row delete.
    else if (cells && cells.length > 1) await page.keyboard.press('Escape');
    else throw new Error('the menu has no entry to delete the rows');
  }
  await page.waitForTimeout(600);
}

// The checkbox's own span is not clickable (its label takes the click), so the
// state is read from the span and the toggle goes through the label.
const FIND_CHECKBOX = {
  matchCase: { at: 0, label: 'Match case' },
  entireCell: { at: 1, label: 'Match entire cell contents' },
  formulas: { at: 3, label: 'Also search within formulas' },
} as const;

// "Edit > Find and replace", replace all, in the selected range. The dialog
// opens on "Specific range" with the selection when it is more than one cell.
export async function replaceAllG(
  page: Page,
  range: string,
  find: string,
  replace: string,
  opts: { matchCase?: boolean; entireCell?: boolean; formulas?: boolean } = {},
) {
  await gotoCellG(page, range);
  await page.locator('#docs-edit-menu').click();
  await page
    .locator(`${SEL.menuItem}:visible`)
    .filter({ hasText: /Find and replace/ })
    .first()
    .click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor({ state: 'visible' });
  const inputs = dlg.locator('input');
  const scope = await inputs.nth(2).inputValue();
  if (!scope.endsWith(range))
    throw new Error(`Find and replace opened on "${scope}", not ${range}`);
  await inputs.nth(0).fill(find);
  await inputs.nth(1).fill(replace);
  for (const [key, { at, label }] of Object.entries(FIND_CHECKBOX)) {
    const box = dlg.locator('[role="checkbox"]').nth(at);
    const want = !!opts[key as keyof typeof opts];
    if (((await box.getAttribute('aria-checked')) === 'true') !== want)
      await dlg.getByText(label, { exact: true }).click();
  }
  await dlg.getByRole('button', { name: 'Replace all' }).click();
  await page.waitForTimeout(800);
  await dlg.getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(400);
}
