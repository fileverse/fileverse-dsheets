import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportProblem, parseCsv, readCsv, readJson, readXlsx } from './export';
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

test('a CSV export reads as one tab of text, with quoted commas, quotes and line ends', () => {
  expect(parseCsv('a,"b,c","d ""e"""\r\n1,,2\r\n')).toEqual([
    ['a', 'b,c', 'd "e"'],
    ['1', '', '2'],
  ]);
  const file = path.join(os.tmpdir(), `e2e-csv-${process.pid}.csv`);
  fs.writeFileSync(file, 'x,y\r\n1,2\r\n');
  const snap = readCsv(file);
  fs.rmSync(file);
  expect(snap.tabs[0].cells).toEqual({
    A1: { text: 'x', formula: null, value: 'x' },
    B1: { text: 'y', formula: null, value: 'y' },
    A2: { text: '1', formula: null, value: '1' },
    B2: { text: '2', formula: null, value: '2' },
  });
});

test('a JSON export reads every tab from its cell list', () => {
  const file = path.join(os.tmpdir(), `e2e-json-${process.pid}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify([
      {
        name: 'Sheet1',
        order: 0,
        celldata: [{ r: 0, c: 0, v: { v: 5, m: '5' } }],
        config: {},
      },
      {
        name: 'Sheet2',
        order: 1,
        celldata: [{ r: 1, c: 1, v: { v: 10, m: '10', f: '=Sheet1!A1*2' } }],
        config: {},
      },
    ]),
  );
  const snap = readJson(file);
  fs.rmSync(file);
  expect(snap.tabs.map((t) => t.name)).toEqual(['Sheet1', 'Sheet2']);
  expect(snap.tabs[1].cells.B2).toEqual({
    text: '10',
    formula: '=Sheet1!A1*2',
    value: 10,
    align: 'right',
  });
});

test('a volatile formula in an export is compared by its formula only', async () => {
  const file = path.join(os.tmpdir(), `e2e-volatile-${process.pid}.xlsx`);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('One');
  ws.getCell('A1').value = {
    formula: 'NOW()',
    result: 46359.88,
  } as ExcelJS.CellFormulaValue;
  ws.getCell('A2').value = {
    formula: 'RAND()',
    result: 0.5,
  } as ExcelJS.CellFormulaValue;
  await wb.xlsx.writeFile(file);
  const snap = await readXlsx(file);
  fs.rmSync(file);
  expect(snap.tabs[0].cells.A1).toEqual({
    text: null,
    formula: '=NOW()',
    value: null,
  });
  expect(snap.tabs[0].cells.A2).toEqual({
    text: null,
    formula: '=RAND()',
    value: null,
  });
});
