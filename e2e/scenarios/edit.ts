import { applyCurrency, typeAt } from '../ui/sheet';
import type { Scenario, Steps } from './model';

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

// Crypto prices are pinned to 2 (fixtures/prices.ts), so 9 becomes 4.50 ETH.
export const EDIT_05: Scenario = {
  id: 'EDIT-05',
  title: 'Formulas over a crypto cell',
  legs: ['prop-off', 'store-on', 'two-windows'],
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
  ],
  known: [],
  steps: async (page) => {
    await cryptoCell(page);
    await formulasOverIt(page);
  },
  twoWindows: {
    a: cryptoCell,
    b: formulasOverIt,
    order: 'a-then-b',
    convergesInV1: true,
  },
};
