import path from 'node:path';
import { typeAt } from '../ui/sheet';
import { selectRange } from '../ui/grid';
import { addTab, clickTab } from '../ui/tabs';
import { setNumberFormat, toolbarToggle } from '../ui/toolbar';
import { importFile } from '../ui/files';
import { richWorkbook, writeCsv } from '../fixtures/workbooks';
import { column } from './structure';
import { scenario, type Scenario, type Steps } from './model';

const fixture = (name: string) =>
  path.join(process.env.E2E_RUN_DIR!, 'fixtures', name);

const richSheet: Steps = async (page) => {
  await column(page, 'A', ['Item', 'Pen', 'Book', 'Total']);
  await column(page, 'B', ['Cost', '2.5', '12', '=SUM(B2:B3)']);
  await typeAt(page, 'C2', '0.25');
  await typeAt(page, 'D2', 'a, "quoted" value');
  await selectRange(page, 'A1:B1');
  await toolbarToggle(page, 'bold');
  await selectRange(page, 'C2');
  await setNumberFormat(page, 'Percent');
  await addTab(page);
  await clickTab(page, 'Sheet2');
  await typeAt(page, 'A1', '=Sheet1!B4*2');
  await clickTab(page, 'Sheet1');
};

export const FILE_01 = scenario(
  'FILE-01',
  'Import a styled workbook with formulas and two tabs as new tabs',
  async (page) => {
    await richWorkbook(fixture('rich.xlsx'));
    await typeAt(page, 'A1', 'kept');
    await importFile(page, 'xlsx', fixture('rich.xlsx'), 'Insert new sheet(s)');
  },
);

export const FILE_02 = scenario(
  'FILE-02',
  'Import a workbook that replaces the sheet',
  async (page) => {
    await richWorkbook(fixture('rich.xlsx'));
    await typeAt(page, 'A1', 'replaced');
    await importFile(page, 'xlsx', fixture('rich.xlsx'), 'Replace dSheet');
  },
);

export const FILE_03 = scenario(
  'FILE-03',
  'Import a CSV file as a new tab',
  async (page) => {
    writeCsv(fixture('plain.csv'), [
      ['name', 'cost', 'link'],
      ['pen', '2.5', 'https://example.com'],
      ['book, large', '12', ''],
    ]);
    await typeAt(page, 'A1', 'kept');
    await importFile(page, 'csv', fixture('plain.csv'), 'Insert new sheet(s)');
  },
);

export const FILE_04 = scenario(
  'FILE-04',
  'Export XLSX of a sheet with formulas, formats and two tabs',
  richSheet,
  {
    exports: ['xlsx'],
    // The branch writes the number format of a typed cell; main writes
    // formats only for cells a tab still holds as `celldata`.
    intended: [
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'C2',
        field: 'style',
        left: null,
        right: '{"fa":"#0.00%"}',
        checkpoint: 'export',
      },
    ],
  },
);

export const FILE_05 = scenario(
  'FILE-05',
  'Export CSV of the shown tab',
  richSheet,
  { exports: ['csv'] },
);

export const FILE_06 = scenario(
  'FILE-06',
  'Export JSON of every tab after visiting both',
  async (page) => {
    await richSheet(page);
    await clickTab(page, 'Sheet2');
    await clickTab(page, 'Sheet1');
  },
  { exports: ['json'] },
);

export const FILES: Scenario[] = [
  FILE_01,
  FILE_02,
  FILE_03,
  FILE_04,
  FILE_05,
  FILE_06,
];
