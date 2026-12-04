import { applyCurrency, typeAt } from '../ui/sheet';
import { addTab, clickTab } from '../ui/tabs';
import { createName } from '../ui/panels';
import {
  addRowsAtBottom,
  clearCells,
  copySelection,
  pasteAt,
  rowCount,
  waitForCell,
} from '../ui/edit';
import { scenario, type Scenario, type Steps } from './model';

const cryptoCell: Steps = async (page) => {
  await typeAt(page, 'C1', '9');
  await applyCurrency(page, 'C1', 'Ethereum (ETH)');
};

const formulasOverIt: Steps = async (page) => {
  await typeAt(page, 'E1', '=C1*2');
  await typeAt(page, 'E2', '=C1');
  await typeAt(page, 'E3', '=IF(C1>5,"big","small")');
  await typeAt(page, 'E4', '="Total: "&C1');
};

export const EDIT_01 = scenario(
  'EDIT-01',
  'Typed values of each kind',
  async (page) => {
    await typeAt(page, 'A1', 'hello');
    await typeAt(page, 'A2', '42');
    await typeAt(page, 'A3', '-3.5');
    await typeAt(page, 'A4', '12%', { exact: false });
    await typeAt(page, 'A5', '2026-12-03', { exact: false });
    await typeAt(page, 'A6', 'TRUE', { exact: false });
    await typeAt(page, 'A7', "'007", { exact: false });
    await typeAt(page, 'A8', '1234567.891');
    await typeAt(
      page,
      'A9',
      'a longer line of text that runs past the edge of its column',
    );
  },
);

export const EDIT_02 = scenario(
  'EDIT-02',
  'Formulas on one tab, then an input changes',
  async (page) => {
    await typeAt(page, 'A1', '5');
    await typeAt(page, 'A2', '7');
    await typeAt(page, 'A3', '=A1+A2');
    await typeAt(page, 'A4', '=SUM(A1:A3)');
    await typeAt(page, 'A5', '=AVERAGE(A1:A2)');
    await typeAt(page, 'A6', '=A3*2-A1');
    await typeAt(page, 'A7', '=IF(A1>3,"yes","no")');
    await typeAt(page, 'A8', '=CONCATENATE("x",A1)');
    await typeAt(page, 'A9', '=ROUND(A2/3,2)');
    await typeAt(page, 'A10', '=MAX(A1:A9)');
    await typeAt(page, 'A1', '6');
  },
);

export const EDIT_03 = scenario(
  'EDIT-03',
  'Formulas across tabs',
  async (page) => {
    await typeAt(page, 'A1', '10');
    await addTab(page);
    await clickTab(page, 'Sheet2');
    await typeAt(page, 'A1', '=Sheet1!A1*2');
    await typeAt(page, 'A2', '=SUM(Sheet1!A1:A3)');
    await clickTab(page, 'Sheet1');
    await typeAt(page, 'A2', '5');
    await typeAt(page, 'B1', '=Sheet2!A1+1');
  },
);

export const EDIT_04 = scenario(
  'EDIT-04',
  'A named range made in the names panel and used',
  async (page) => {
    await typeAt(page, 'A1', '3');
    await typeAt(page, 'A2', '4');
    await createName(page, 'Pair', 'A1:A2');
    await typeAt(page, 'A3', '=SUM(Pair)');
    await typeAt(page, 'A4', '=AVERAGE(Pair)');
    await typeAt(page, 'A1', '5');
  },
);

// Crypto prices are pinned to 2 (fixtures/prices.ts), so 9 becomes 4.50 ETH.
export const EDIT_05 = scenario(
  'EDIT-05',
  'Formulas over a crypto cell',
  async (page) => {
    await cryptoCell(page);
    await formulasOverIt(page);
  },
  {
    intended: [
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'C1',
        field: 'text',
        left: '4.50 ETH',
        right: '4.50 ETH',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E1',
        field: 'text',
        left: '9',
        right: '9.00 ETH',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E2',
        field: 'text',
        left: '4.5',
        right: '4.50 ETH',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E3',
        field: 'text',
        left: 'small',
        right: 'small',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E4',
        field: 'text',
        left: 'Total: 4.5',
        right: 'Total: 4.5',
      },
      // A result with a unit is stored as text, as a crypto SUM is.
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E1',
        field: 'value',
        left: 9,
        right: '9.00 ETH',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E1',
        field: 'style',
        left: '{"tb":"1"}',
        right: '{"tb":"1","fa":"@"}',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E2',
        field: 'value',
        left: 4.5,
        right: '4.50 ETH',
      },
      {
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'E2',
        field: 'style',
        left: '{"tb":"1"}',
        right: '{"tb":"1","fa":"@"}',
      },
    ],
    twoWindows: {
      a: cryptoCell,
      b: formulasOverIt,
      order: 'a-then-b',
      convergesInV1: true,
    },
  },
);

export const EDIT_06 = scenario(
  'EDIT-06',
  'Mixed units, crypto ranges and a name over a crypto cell',
  async (page) => {
    await typeAt(page, 'C1', '9');
    await applyCurrency(page, 'C1', 'Ethereum (ETH)');
    await typeAt(page, 'C2', '6');
    await applyCurrency(page, 'C2', 'Ethereum (ETH)');
    await typeAt(page, 'D1', '4');
    await applyCurrency(page, 'D1', 'Bitcoin (BTC)');
    await typeAt(page, 'D2', '2');
    await applyCurrency(page, 'D2', 'Bitcoin (BTC)');
    await createName(page, 'Rate', 'C1');
    await typeAt(page, 'F1', '=C1+D1');
    await typeAt(page, 'F2', '=SUM(C1:C2)');
    await typeAt(page, 'F3', '=SUM(C1:C2)+SUM(D1:D2)');
    await typeAt(page, 'F4', '=Rate*2');
    await typeAt(page, 'F5', '=C1*D1');
  },
  {
    known: [
      {
        id: 'K-name-crypto',
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'F4',
        field: 'text',
        left: '9.00 BTC',
        right: '9',
      },
      {
        id: 'K-name-crypto',
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'F4',
        field: 'value',
        left: '9.00 BTC',
        right: 9,
      },
      {
        id: 'K-name-crypto',
        leg: 'prop-off',
        tab: 'Sheet1',
        cell: 'F4',
        field: 'style',
        left: '{"tb":"1","fa":"@"}',
        right: '{"tb":"1"}',
      },
    ],
  },
);

export const EDIT_07 = scenario(
  'EDIT-07',
  'A chain of 500 formulas, then its first input changes',
  async (page) => {
    await typeAt(page, 'A1', '1');
    await typeAt(page, 'A2', '=A1+1');
    while ((await rowCount(page)) < 500) await addRowsAtBottom(page);
    for (let n = 1; n < 499; ) {
      const k = Math.min(n, 499 - n);
      await copySelection(page, `A2:A${1 + k}`);
      await pasteAt(page, `A${2 + n}`);
      n += k;
    }
    await waitForCell(page, 'Sheet1', 'A500', '500', 120_000);
    await typeAt(page, 'A1', '2');
    await waitForCell(page, 'Sheet1', 'A500', '501', 120_000);
  },
  { timeoutMs: 900_000 },
);

export const EDIT_08 = scenario(
  'EDIT-08',
  'A whole-column formula after rows are added at the bottom',
  async (page) => {
    await typeAt(page, 'A1', '1');
    await typeAt(page, 'A2', '2');
    await typeAt(page, 'A3', '3');
    await typeAt(page, 'B1', '=SUM(A:A)');
    const before = await rowCount(page);
    await addRowsAtBottom(page);
    await typeAt(page, `A${before + 1}`, '10');
  },
  { timeoutMs: 600_000 },
);

export const EDIT_09 = scenario(
  'EDIT-09',
  'Volatile formulas (formula text compared, value not)',
  async (page) => {
    await typeAt(page, 'A1', '=NOW()');
    await typeAt(page, 'A2', '=TODAY()');
    await typeAt(page, 'A3', '=RAND()');
    await typeAt(page, 'A4', '=RANDBETWEEN(1,1)');
    await typeAt(page, 'A5', '=A4*0');
  },
);

export const EDIT_10 = scenario(
  'EDIT-10',
  'Clearing cells, including a formula input',
  async (page) => {
    await typeAt(page, 'A1', '1');
    await typeAt(page, 'A2', '2');
    await typeAt(page, 'B1', '=A1+A2');
    await typeAt(page, 'C1', 'x');
    await typeAt(page, 'C2', 'y');
    await clearCells(page, 'A1:A2');
    await clearCells(page, 'C1');
  },
);

export const EDIT: Scenario[] = [
  EDIT_01,
  EDIT_02,
  EDIT_03,
  EDIT_04,
  EDIT_05,
  EDIT_06,
  EDIT_07,
  EDIT_08,
  EDIT_09,
  EDIT_10,
];
