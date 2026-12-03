import { typeAt } from '../ui/sheet';
import { insertRowAbove } from '../collab/session';
import type { Scenario, Steps } from './model';

const oneTwo: Steps = async (page) => {
  await typeAt(page, 'A1', 'one');
  await typeAt(page, 'A2', 'two');
};

export const C_01: Scenario = {
  id: 'C-01',
  title:
    'A row insert in one window and an edit below it in the other, at the same time',
  legs: ['two-windows'],
  intended: [],
  known: [],
  steps: async (page) => {
    await oneTwo(page);
    await insertRowAbove(page, 2);
    await typeAt(page, 'A6', 'from b');
  },
  twoWindows: {
    setup: oneTwo,
    a: (page) => insertRowAbove(page, 2),
    b: (page) => typeAt(page, 'A5', 'from b', { concurrent: true }),
    order: 'parallel',
    convergesInV1: false,
    check: (snap) => {
      const cells = snap.tabs[0]?.cells ?? {};
      const fromB = ['A5', 'A6'].filter((ref) => cells[ref]?.text === 'from b');
      return [
        ...(cells.A1?.text === 'one'
          ? []
          : [`A1 is ${JSON.stringify(cells.A1?.text ?? null)}, want "one"`]),
        ...(cells.A3?.text === 'two'
          ? []
          : [`A3 is ${JSON.stringify(cells.A3?.text ?? null)}, want "two"`]),
        ...(fromB.length === 1
          ? []
          : [`"from b" is in ${fromB.length} of A5 and A6, want 1`]),
      ];
    },
  },
};
