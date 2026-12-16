import path from 'node:path';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exportFile, focusGrid, openNewSheet, typeAt } from '../ui/sheet';
import { readRawSheets, readSnapshot } from '../read/page';
import { cellMenu, colMenu, resizeCol, resizeRow, rowMenu } from '../ui/menus';
import { dragFillTo, dragMoveTo, selectRange } from '../ui/grid';
import {
  addTab,
  clickTab,
  deleteTab,
  renameTab,
  tabMenu,
  unhideTab,
} from '../ui/tabs';
import {
  GREEN,
  RED,
  alignH,
  applyPercent,
  clearFormat,
  decimalLess,
  decimalMore,
  mergeCells,
  pickColor,
  redo,
  setBorder,
  setFont,
  setDateFormat,
  setFontSize,
  setNumberFormat,
  setWrap,
  toolbarToggle,
  undo,
} from '../ui/toolbar';
import {
  addCheckbox,
  addComment,
  addDropdown,
  addRule,
  createFilter,
  createName,
  deleteRule,
  editRule,
  filterOut,
  insertLink,
  removeLink,
} from '../ui/panels';
import {
  clearCells,
  copySelection,
  cutSelection,
  fillSelection,
  mustChange,
  pasteAt,
} from '../ui/edit';
import { importFile } from '../ui/files';
import { readDsheet, runDsheetSteps } from '../parity/dsheet-steps';
import { readExport } from '../read/export';
import { richWorkbook, writeCsv } from '../fixtures/workbooks';
import { CONTEXT } from '../fixtures/context';
import type { TargetName } from '../targets';

const sides: [TargetName, boolean][] = [
  ['main', false],
  ['branch', false],
  ['branch', true],
];
const tab = async (page: Page, name = 'Sheet1') =>
  (await readSnapshot(page)).tabs.find((t) => t.name === name)!;
const text = async (page: Page, ref: string, name = 'Sheet1') =>
  (await tab(page, name)).cells[ref]?.text ?? null;

for (const [target, store] of sides)
  test.describe(`ui helpers ${target} store=${store}`, () => {
    test.beforeEach(() => test.setTimeout(240_000));
    const open = async (browser: Browser) => {
      const page = await (await browser.newContext(CONTEXT)).newPage();
      await openNewSheet(page, target, { store });
      return page;
    };

    test('grid and menus', async ({ browser }) => {
      const page = await open(browser);
      for (const [ref, v] of [
        ['A1', '1'],
        ['A2', '2'],
        ['A3', '3'],
        ['B1', 'b'],
      ])
        await typeAt(page, ref, v);
      await rowMenu(page, 2, 'Insert 1 rows above');
      expect(await text(page, 'A3')).toBe('2');
      await colMenu(page, 'A', 'Insert 1 columns to the left');
      expect(await text(page, 'B1')).toBe('1');
      await selectRange(page, 'B1');
      await cellMenu(
        page,
        'B1',
        'Insert cells',
        'Insert cells and shift right',
      );
      expect(await text(page, 'C1')).toBe('1');
      await clearCells(page, 'C1');
      expect(await text(page, 'C1')).toBeNull();
      await resizeRow(page, 2, 40);
      await resizeCol(page, 'B', 150);
      const t = await tab(page);
      expect(t.rowHeights['2']).toBe(40);
      expect(t.colWidths.B).toBe(150);
    });

    test('tabs', async ({ browser }) => {
      const page = await open(browser);
      await addTab(page);
      await clickTab(page, 'Sheet2');
      await typeAt(page, 'A1', 'two');
      await renameTab(page, 'Sheet2', "It's");
      await tabMenu(page, 'Sheet1', 'Duplicate');
      await tabMenu(page, 'Sheet1', 'Move right');
      await tabMenu(page, "It's", 'Hide');
      let names = (await readSnapshot(page)).tabs.map((t) => [
        t.name,
        t.hidden,
      ]);
      expect(names).toContainEqual(["It's", true]);
      expect(names.map((n) => n[0])).toContain('Sheet1(Copy)');
      await unhideTab(page, "It's");
      await deleteTab(page, 'Sheet1(Copy)');
      names = (await readSnapshot(page)).tabs.map((t) => [t.name, t.hidden]);
      expect(names).toEqual([
        ['Sheet1', false],
        ["It's", false],
      ]);
    });

    test('toolbar', async ({ browser }) => {
      const page = await open(browser);
      for (const ref of ['A1', 'A2', 'A3', 'A4'])
        await typeAt(page, ref, '1234.5');
      await selectRange(page, 'A1');
      await toolbarToggle(page, 'bold');
      await selectRange(page, 'A2');
      await setFont(page, 'Verdana');
      await setFontSize(page, '14');
      await selectRange(page, 'A3');
      await setNumberFormat(page, 'Percent');
      await pickColor(page, 'font-color', RED);
      await pickColor(page, 'background', GREEN);
      await selectRange(page, 'C1:D2');
      await setBorder(page, 'all');
      await selectRange(page, 'F1:G2');
      await mergeCells(page, 'Merge all');
      await selectRange(page, 'A4');
      await setWrap(page, 'wrap');
      const t = await tab(page);
      expect(t.cells.A1.style).toContain('"bl":"1"');
      expect(t.cells.A2.style).toContain('Verdana');
      expect(t.cells.A3.style).toContain('"fa"');
      expect(t.cells.A3.style).toContain('"fc"');
      expect(t.cells.A3.style).toContain('"bg"');
      expect(t.borders?.length).toBeGreaterThan(0);
      expect(t.merges).toEqual(['F1:G2']);
      expect(t.cells.A4.style).toMatch(/"tb":"(2|wrap)"/);
      await undo(page);
      await redo(page);
    });

    test('panels', async ({ browser }) => {
      const page = await open(browser);
      for (const [ref, v] of [
        ['A1', '5'],
        ['A2', '1'],
        ['A3', '9'],
      ])
        await typeAt(page, ref, v);
      await createName(page, 'Block', 'A1:A3');
      await insertLink(page, 'C1', 'site', 'https://example.com');
      await addRule(page, 'A1:A3', 'Greater than', '4');
      await addDropdown(page, 'D1:D2', ['low', 'high']);
      await addCheckbox(page, 'E1', 'yes', 'no');
      await addComment(page, 'B2', 'note');
      await createFilter(page, 'A1:A3');
      await filterOut(page, 0, '9');
      const snap = await readSnapshot(page);
      const t = snap.tabs[0];
      expect(snap.names).toEqual(['Block=Sheet1!A1:A3']);
      expect(Object.keys(t.hyperlinks ?? {})).toEqual(['C1']);
      expect(t.rules?.length).toBe(1);
      expect(Object.keys(t.validations ?? {}).sort()).toEqual([
        'D1',
        'D2',
        'E1',
      ]);
      expect(t.cells.B2?.style).toContain('"ps":"comment"');
      expect(t.filter).not.toBeNull();
      expect(t.hiddenRows).toEqual([3]);
    });

    test('clipboard, fill and move', async ({ browser }) => {
      const page = await open(browser);
      await typeAt(page, 'A1', '2');
      await typeAt(page, 'B1', '=A1*3');
      await copySelection(page, 'B1');
      await pasteAt(page, 'B2');
      expect((await tab(page)).cells.B2?.formula).toBe('=A2*3');
      await typeAt(page, 'D1', '1');
      await typeAt(page, 'D2', '2');
      await selectRange(page, 'D1:D2');
      await dragFillTo(page, 'D5');
      expect(await text(page, 'D5')).toBe('5');
      await fillSelection(page, 'F1:F3', '7');
      expect(await text(page, 'F3')).toBe('7');
      await selectRange(page, 'D1:D2');
      await dragMoveTo(page, 'H6');
      expect(await text(page, 'H5')).toBe('1');
    });

    test('every other helper has its effect', async ({ browser }) => {
      const page = await open(browser);
      for (const [ref, v] of [
        ['A1', '1'],
        ['A2', '2'],
        ['A3', '3'],
        ['A4', '4'],
        ['B1', 'b'],
        ['C1', 'c'],
      ])
        await typeAt(page, ref, v);
      await selectRange(page, 'A1');
      await toolbarToggle(page, 'italic');
      await toolbarToggle(page, 'strike-through');
      await setFontSize(page, '18');
      await alignH(page, 'center');
      const a1 = (await tab(page)).cells.A1.style;
      expect(a1).toContain('"it":"1"');
      expect(a1).toContain('"cl":"1"');
      expect(a1).toContain('"fs":"18"');
      expect(a1).toMatch(/"ht":"(0|center)"/);
      await selectRange(page, 'D1:E2');
      await setBorder(page, 'outside');
      expect(JSON.stringify((await tab(page)).borders)).toContain('outside');
      await mergeCells(page, 'Merge Horizontally');
      expect((await tab(page)).merges.sort()).toEqual(['D1:E1', 'D2:E2']);
      await mergeCells(page, 'Unmerge');
      expect((await tab(page)).merges).toEqual([]);
      await rowMenu(page, 4, 'Hide selected Row');
      expect((await tab(page)).hiddenRows).toHaveLength(1);
      await mustChange(page, 'unhide rows', async () => {
        await focusGrid(page);
        await page.keyboard.press('ControlOrMeta+Shift+9');
      });
      expect((await tab(page)).hiddenRows).toEqual([]);
      await rowMenu(page, 2, 'Freeze upto current row');
      expect((await tab(page)).frozen).not.toBeNull();
      await cutSelection(page, 'C1');
      await pasteAt(page, 'C5');
      expect(await text(page, 'C5')).toBe('c');
      expect(await text(page, 'C1')).toBeNull();
      await selectRange(page, 'B1');
      await cellMenu(page, 'B1', 'Delete cells', 'Delete cells and shift up');
      expect(await text(page, 'B1')).toBeNull();
      await addRule(page, 'A1:A3', 'Greater than', '1');
      expect((await tab(page)).rules).toHaveLength(1);
      await editRule(page, 'A1:A3', 0, '2');
      expect((await tab(page)).rules?.[0]).toContain('"conditionValue":["2"]');
      await deleteRule(page, 'A1:A3', 0);
      expect((await tab(page)).rules ?? []).toEqual([]);
      await insertLink(page, 'F3', 'x', 'https://example.com');
      expect((await tab(page)).hyperlinks?.F3).toContain('example.com');
      await removeLink(page, 'F3');
      expect((await tab(page)).hyperlinks?.F3).toBeUndefined();
    });

    test('files', async ({ browser }) => {
      const page = await open(browser);
      const run = process.env.E2E_RUN_DIR!;
      const xlsx = path.join(run, 'fixtures', 'rich.xlsx');
      const csv = path.join(run, 'fixtures', 'plain.csv');
      await richWorkbook(xlsx);
      writeCsv(csv, [
        ['name', 'n'],
        ['a', '1'],
        ['b', '2'],
      ]);
      await importFile(page, 'xlsx', xlsx, 'Insert new sheet(s)');
      await importFile(page, 'csv', csv, 'Insert new sheet(s)');
      const names = (await readRawSheets(page)).map((s) => s.name);
      expect(names).toEqual(
        expect.arrayContaining(['Sheet1', 'Data', 'Calc', 'plain.csv']),
      );
      expect(await text(page, 'B4', 'Data')).toBe('14.5');
      const out = path.join(run, 'exports', `probe-${target}-${store}.json`);
      await exportFile(page, 'json', out);
      expect((await readExport('json', out)).tabs.map((t) => t.name)).toEqual(
        expect.arrayContaining(['Data', 'Calc']),
      );
    });
  });

// Helpers the parity suite needs (percent, decimals, date format). Only the
// branch build with the store on is the parity side, so only it is probed.
test.describe('parity toolbar helpers branch store=true', () => {
  test.beforeEach(() => test.setTimeout(240_000));
  const open = async (browser: Browser) => {
    const page = await (await browser.newContext(CONTEXT)).newPage();
    await openNewSheet(page, 'branch', { store: true });
    return page;
  };
  const cell = async (page: Page, ref: string) => (await tab(page)).cells[ref];

  test('percent changes a typed 5', async ({ browser }) => {
    const page = await open(browser);
    await typeAt(page, 'A1', '5');
    await selectRange(page, 'A1');
    await applyPercent(page);
    const c = await cell(page, 'A1');
    console.log('percent on 5 ->', JSON.stringify(c));
    expect(c.text).not.toBe('5');
    expect(c.text).toContain('%');
  });

  test('decimal more and less change the shown text', async ({ browser }) => {
    const page = await open(browser);
    await typeAt(page, 'A1', '1.5');
    await selectRange(page, 'A1');
    await decimalMore(page);
    const more = (await cell(page, 'A1')).text;
    console.log('1.5 after more ->', more);
    expect(more).not.toBe('1.5');
    await decimalLess(page);
    const less = (await cell(page, 'A1')).text;
    console.log('after less ->', less);
    expect(less).not.toBe(more);
  });

  test('clear format removes the bold of a cell', async ({ browser }) => {
    const page = await open(browser);
    await typeAt(page, 'A1', '5');
    await selectRange(page, 'A1');
    await toolbarToggle(page, 'bold');
    await selectRange(page, 'A1');
    const bold = await cell(page, 'A1');
    await clearFormat(page);
    const cleared = await cell(page, 'A1');
    console.log('after clear format ->', JSON.stringify(cleared));
    expect(cleared.style).not.toEqual(bold.style);
  });

  test('date format shows a serial number as a date', async ({ browser }) => {
    const page = await open(browser);
    await typeAt(page, 'A1', '46043');
    await selectRange(page, 'A1');
    await setDateFormat(page);
    const c = await cell(page, 'A1');
    console.log('46043 as date ->', JSON.stringify(c));
    expect(c.text).toMatch(/^21\/0?1\/2026$/);
  });

  test('align reads back as left, center and right', async ({ browser }) => {
    const page = await open(browser);
    await typeAt(page, 'A1', '5');
    for (const where of ['left', 'center', 'right'] as const) {
      await selectRange(page, 'A1');
      await alignH(page, where);
      expect((await cell(page, 'A1')).align).toBe(where);
    }
  });

  test('the step driver runs a case and reads only its ranges', async ({
    browser,
  }) => {
    const page = await open(browser);
    await typeAt(page, 'Z9', 'outside');
    const edits = await runDsheetSteps(page, [
      { do: 'type', at: 'A1', text: '5' },
      { do: 'format', at: 'A1', kind: 'percent' },
      { do: 'type', at: 'A3', text: '1' },
      { do: 'type', at: 'A4', text: '2' },
      { do: 'fill', from: 'A3:A4', to: 'A6' },
      { do: 'type', at: 'C1', text: '5%' },
      { do: 'edit', at: 'C1' },
    ]);
    console.log('editor text ->', JSON.stringify(edits));
    const snap = await readDsheet(page, ['A1:C6']);
    const cells = snap.tabs[0].cells;
    expect(Object.keys(cells).sort()).toEqual(
      ['A1', 'A3', 'A4', 'A5', 'A6', 'C1'].sort(),
    );
    expect(cells.A1.text).toBe('500.00%');
    expect(cells.A5.text).toBe('3');
    expect(cells.A6.text).toBe('4');
    expect(typeof edits.C1).toBe('string');
    expect(edits.C1.length).toBeGreaterThan(0);
  });
});
