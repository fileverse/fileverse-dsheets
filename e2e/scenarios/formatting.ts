import { typeAt } from '../ui/sheet';
import { resizeCol, resizeRow, rowMenu } from '../ui/menus';
import { selectRange } from '../ui/grid';
import {
  GREEN,
  RED,
  alignH,
  mergeCells,
  pickColor,
  setBorder,
  setFont,
  setFontSize,
  setNumberFormat,
  setWrap,
  toolbarToggle,
} from '../ui/toolbar';
import { insertLink, removeLink } from '../ui/panels';
import { column } from './structure';
import { scenario, type Scenario } from './model';

const LONG = 'a long line of text that does not fit in one column';

export const FMT_01 = scenario(
  'FMT-01',
  'Font, fill and borders',
  async (page) => {
    await column(page, 'A', [
      'bold',
      'italic',
      'strike',
      'font',
      'red',
      'green',
    ]);
    await selectRange(page, 'A1');
    await toolbarToggle(page, 'bold');
    await selectRange(page, 'A2');
    await toolbarToggle(page, 'italic');
    await selectRange(page, 'A3');
    await toolbarToggle(page, 'strike-through');
    await selectRange(page, 'A4');
    await setFont(page, 'Verdana');
    await setFontSize(page, '14');
    await selectRange(page, 'A5');
    await pickColor(page, 'font-color', RED);
    await selectRange(page, 'A6');
    await pickColor(page, 'background', GREEN);
    await selectRange(page, 'C1:D3');
    await setBorder(page, 'all');
    await selectRange(page, 'C5:D6');
    await setBorder(page, 'outside');
  },
);

export const FMT_02 = scenario('FMT-02', 'Number formats', async (page) => {
  await column(page, 'A', [
    '1234.5',
    '0.25',
    '45000',
    '3',
    '12',
    '1234.5',
    '0.5',
  ]);
  const formats: [string, string][] = [
    ['A1', 'Number'],
    ['A2', 'Percent'],
    ['A3', 'Date'],
    ['A4', 'Currency'],
    ['A5', 'Plain'],
    ['A6', 'Scientific'],
  ];
  for (const [ref, label] of formats) {
    await selectRange(page, ref);
    await setNumberFormat(page, label);
  }
  await selectRange(page, 'A7');
  await toolbarToggle(page, 'percentage-format');
});

export const FMT_03 = scenario('FMT-03', 'Merge and unmerge', async (page) => {
  await typeAt(page, 'B2', 'top');
  await selectRange(page, 'B2:C3');
  await mergeCells(page, 'Merge all');
  await selectRange(page, 'E2:F2');
  await mergeCells(page, 'Merge Horizontally');
  await typeAt(page, 'B5', 'v');
  await selectRange(page, 'B5:B7');
  await mergeCells(page, 'Merge Vertically');
  await selectRange(page, 'E2:F2');
  await mergeCells(page, 'Unmerge');
});

export const FMT_04 = scenario(
  'FMT-04',
  'Freeze rows, then insert above the freeze line',
  async (page) => {
    await column(page, 'A', ['1', '2', '3', '4', '5', '6']);
    await rowMenu(page, 3, 'Freeze upto current row');
    await rowMenu(page, 2, 'Insert 1 rows above');
    await typeAt(page, 'A2', 'new');
  },
);

export const FMT_05 = scenario(
  'FMT-05',
  'Row heights and column widths',
  async (page) => {
    await typeAt(page, 'B2', 'wide');
    await resizeRow(page, 2, 40);
    await resizeCol(page, 'B', 150);
    await resizeRow(page, 4, 12);
    await resizeCol(page, 'D', 60);
  },
);

export const FMT_06 = scenario(
  'FMT-06',
  'Wrap, overflow, clip and alignment',
  async (page) => {
    await typeAt(page, 'A1', LONG);
    await typeAt(page, 'B3', LONG);
    await typeAt(page, 'C5', LONG);
    await typeAt(page, 'E1', 'c');
    await typeAt(page, 'E2', 'r');
    await selectRange(page, 'A1');
    await setWrap(page, 'wrap');
    await selectRange(page, 'B3');
    await setWrap(page, 'wrap');
    await setWrap(page, 'overflow');
    await selectRange(page, 'C5');
    await setWrap(page, 'clip');
    await selectRange(page, 'E1');
    await alignH(page, 'center');
    await selectRange(page, 'E2');
    await alignH(page, 'right');
  },
);

export const FMT_07 = scenario(
  'FMT-07',
  'Hyperlinks added and removed',
  async (page) => {
    await insertLink(page, 'B2', 'site', 'https://example.com');
    await insertLink(page, 'B3', 'docs', 'https://example.org/docs');
    await insertLink(page, 'B4', 'gone', 'https://example.net');
    await removeLink(page, 'B4');
  },
);

export const FORMATTING: Scenario[] = [
  FMT_01,
  FMT_02,
  FMT_03,
  FMT_04,
  FMT_05,
  FMT_06,
  FMT_07,
];
