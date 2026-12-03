import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportProblem, readXlsx } from './export';
import type { Snapshot } from './types';

test('an exported workbook reads as a snapshot: formulas with results, merges, hidden rows and tabs', async () => {
  const file = path.join(os.tmpdir(), `e2e-export-${process.pid}.xlsx`);
  const wb = new ExcelJS.Workbook();
  const one = wb.addWorksheet('One');
  one.getCell('A1').value = 9;
  one.getCell('B1').value = {
    formula: 'A1*2',
    result: 18,
  } as ExcelJS.CellFormulaValue;
  one.getCell('C1').value = 'text';
  one.mergeCells('A3:B4');
  one.getCell('A5').value = 'hidden row';
  one.getRow(5).hidden = true;
  const two = wb.addWorksheet('Two');
  two.state = 'hidden';
  two.getCell('A1').value = 'x';
  await wb.xlsx.writeFile(file);
  const snap = await readXlsx(file);
  fs.rmSync(file);
  expect(snap.tabs.map((t) => [t.name, t.hidden])).toEqual([
    ['One', false],
    ['Two', true],
  ]);
  expect(snap.tabs[0].cells.A1).toEqual({ text: '9', formula: null, value: 9 });
  expect(snap.tabs[0].cells.B1).toEqual({
    text: '18',
    formula: '=A1*2',
    value: 18,
  });
  expect(snap.tabs[0].merges).toEqual(['A3:B4']);
  expect(snap.tabs[0].hiddenRows).toEqual([5]);
});

test('an export that is missing or empty while the sheet has cells is a problem', () => {
  const tab = (cells: Snapshot['tabs'][number]['cells']) => ({
    tabs: [
      {
        name: 'Sheet1',
        hidden: false,
        cells,
        merges: [],
        hiddenRows: [],
        hiddenCols: [],
        rowHeights: {},
        colWidths: {},
        frozen: null,
      },
    ],
  });
  const full = tab({ A1: { text: 'x', formula: null, value: 'x' } });
  expect(exportProblem(full, null)).toBe('no exported file');
  expect(exportProblem(full, tab({}))).toBe('the exported file has no cells');
  expect(exportProblem(full, full)).toBeUndefined();
  expect(exportProblem(tab({}), tab({}))).toBeUndefined();
});

test('a sheet whose only cells are formatted but empty has nothing an export must carry', () => {
  const tab = (cells: Snapshot['tabs'][number]['cells']) => ({
    tabs: [
      {
        name: 'Sheet1',
        hidden: false,
        cells,
        merges: [],
        hiddenRows: [],
        hiddenCols: [],
        rowHeights: {},
        colWidths: {},
        frozen: null,
      },
    ],
  });
  const styled = tab({
    A1: { text: null, formula: null, value: null, style: '{"bg":"#ff0000"}' },
  });
  expect(exportProblem(styled, tab({}))).toBeUndefined();
});
