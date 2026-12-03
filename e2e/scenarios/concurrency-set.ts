import type { Page } from '@playwright/test';
import { typeAt } from '../ui/sheet';
import { menuItem, rowMenu } from '../ui/menus';
import { cellPoint, expectSelected, home, selectRange } from '../ui/grid';
import { renameTab } from '../ui/tabs';
import { addRule, editRule } from '../ui/panels';
import { toolbarToggle, undo } from '../ui/toolbar';
import { mustChange } from '../ui/edit';
import { readRowHeights } from '../read/page';
import { rowHeaderY } from '../collab/rows';
import { SELECTORS } from '../ui/selectors';
import { column } from './structure';
import type { Scenario, Steps, TwoWindowSplit } from './model';
import type { Snapshot } from '../read/types';

const textAt = (snap: Snapshot, ref: string) =>
  snap.tabs[0]?.cells[ref]?.text ?? null;

const expectColumn = (snap: Snapshot, want: (string | null)[]) =>
  want.flatMap((w, i) => {
    const got = textAt(snap, `A${i + 1}`);
    return got === w
      ? []
      : [`A${i + 1} is ${JSON.stringify(got)}, want ${JSON.stringify(w)}`];
  });

const concurrent = (
  id: string,
  title: string,
  setup: Steps,
  a: Steps,
  b: Steps,
  check: (snap: Snapshot) => string[],
  extra: Pick<TwoWindowSplit, 'offline' | 'then'> = {},
): Scenario => ({
  id,
  title,
  legs: ['two-windows'],
  intended: [],
  known: [],
  steps: async (page) => {
    await setup(page);
    await a(page);
    await b(page);
    if (extra.then) await extra.then.b(page);
  },
  twoWindows: {
    setup,
    a,
    b,
    order: 'parallel',
    offline: 'both',
    convergesInV1: false,
    check,
    ...extra,
  },
});

export const con03Check = (snap: Snapshot): string[] => {
  if (textAt(snap, 'C2') !== 'note')
    return [
      `C2 is ${JSON.stringify(textAt(snap, 'C2'))}, want "note" (outside the sorted range)`,
    ];
  const got = ['A1', 'A2', 'A3', 'A4', 'A5'].map((r) => textAt(snap, r));
  const want = ['1', '2', '4', '5', '99'];
  if (JSON.stringify([...got].sort()) !== JSON.stringify(want))
    return [`A1:A5 holds ${[...got].sort().join(',')}, want ${want.join(',')}`];
  const rest = got.filter((t) => t !== '99').map(Number);
  return rest.every((n, i) => i === 0 || rest[i - 1] < n)
    ? []
    : [`A1:A5 is ${got.join(',')}: the values other than 99 are not ascending`];
};

export const con04Hidden = (snap: Snapshot): string[] =>
  expectColumn(snap, [null, null, null]);

export const con04Back = (snap: Snapshot): string[] => [
  ...expectColumn(snap, ['x', 'y', 'z', null, null, null]),
  ...['A1', 'A2', 'A3']
    .filter(
      (r) => !String(snap.tabs[0]?.cells[r]?.style ?? '').includes('"bl":"1"'),
    )
    .map((r) => `${r} lost its bold after the undo`),
];

const five: Steps = (page) => column(page, 'A', ['1', '2', '3', '4', '5']);

const deleteRows = (page: Page, from: number, to: number) =>
  mustChange(page, `delete rows ${from} to ${to}`, async () => {
    await home(page);
    const heights = await readRowHeights(page, to);
    const header = page.locator(SELECTORS.rowHeader);
    await header.click({ position: { x: 10, y: rowHeaderY(heights, from) } });
    await header.click({
      position: { x: 10, y: rowHeaderY(heights, to) },
      modifiers: ['Shift'],
    });
    await header.click({
      button: 'right',
      position: { x: 10, y: rowHeaderY(heights, from) },
    });
    await expectSelected(page, `rows ${from} to ${to}`, from - 1, null);
    await expectSelected(page, `rows ${from} to ${to}`, to - 1, null);
    await menuItem(page, 'Delete selected Row');
  });

export const CON_01 = concurrent(
  'CON-01',
  'Both windows insert a row above the same row',
  five,
  (p) => rowMenu(p, 3, 'Insert 1 rows above'),
  (p) => rowMenu(p, 3, 'Insert 1 rows above'),
  (snap) => expectColumn(snap, ['1', '2', null, null, '3', '4', '5']),
);

export const CON_02 = concurrent(
  'CON-02',
  'A deletes a row while B types into it',
  five,
  (p) => rowMenu(p, 3, 'Delete selected Row'),
  (p) => typeAt(p, 'A3', 'typed'),
  (snap) => {
    const problems = expectColumn(snap, ['1', '2', '4', '5']);
    const cells = Object.values(snap.tabs[0]?.cells ?? {});
    return cells.some((c) => c.text === 'typed')
      ? [...problems, 'the edit to the deleted row survived']
      : problems;
  },
);

export const CON_03 = concurrent(
  'CON-03',
  'A sorts a range while B edits inside it and beside it',
  (p) => column(p, 'A', ['5', '3', '1', '4', '2']),
  (p) =>
    mustChange(p, 'sort A1:A5', async () => {
      await selectRange(p, 'A1:A5');
      await p.locator('.fortune-cell-area').click({
        button: 'right',
        position: await cellPoint(p, 'A1'),
      });
      await menuItem(p, 'Ascending sort');
    }),
  async (p) => {
    await typeAt(p, 'A2', '99');
    await typeAt(p, 'C2', 'note');
  },
  con03Check,
);

export const CON_04 = concurrent(
  'CON-04',
  'A formats a range while B deletes every row it covers, then B undoes',
  (p) => column(p, 'A', ['x', 'y', 'z']),
  async (p) => {
    await selectRange(p, 'A1:A3');
    await toolbarToggle(p, 'bold');
  },
  (p) => deleteRows(p, 1, 3),
  con04Hidden,
  { then: { b: (p) => undo(p), check: con04Back } },
);

export const CON_05 = concurrent(
  'CON-05',
  'Both windows rename the same tab',
  (p) => typeAt(p, 'A1', 'x'),
  (p) => renameTab(p, 'Sheet1', 'Alpha'),
  (p) => renameTab(p, 'Sheet1', 'Beta'),
  (snap) =>
    snap.tabs.length === 1 && ['Alpha', 'Beta'].includes(snap.tabs[0].name)
      ? []
      : [
          `tabs are ${snap.tabs.map((t) => t.name).join(',')}, want one of Alpha or Beta`,
        ],
);

export const CON_06 = concurrent(
  'CON-06',
  'Both windows edit the same conditional-format rule (last writer wins)',
  async (p) => {
    await five(p);
    await addRule(p, 'A1:A5', 'Greater than', '2');
  },
  (p) => editRule(p, 'A1:A5', 0, '3'),
  (p) => editRule(p, 'A1:A5', 0, '4'),
  (snap) => {
    const rules = snap.tabs[0]?.rules ?? [];
    return rules.length === 1 && /"conditionValue":\["[34]"\]/.test(rules[0])
      ? []
      : [`rules are ${JSON.stringify(rules)}, want one rule with value 3 or 4`];
  },
);

export const CON_07 = concurrent(
  'CON-07',
  'B goes offline, both keep editing, B reconnects',
  (p) => typeAt(p, 'A1', 'start'),
  async (p) => {
    await typeAt(p, 'B1', 'from a');
    await typeAt(p, 'B2', 'a again');
  },
  async (p) => {
    await typeAt(p, 'C1', 'from b');
    await typeAt(p, 'C2', 'b again');
  },
  (snap) => {
    const missing = ['B1', 'B2', 'C1', 'C2'].filter(
      (r) => textAt(snap, r) === null,
    );
    return missing.length ? [`missing edits: ${missing.join(',')}`] : [];
  },
  { offline: 'b' },
);

export const CON_09 = concurrent(
  'CON-09',
  'Both windows insert rows above a freeze line',
  async (p) => {
    await column(p, 'A', ['1', '2', '3', '4', '5', '6']);
    await rowMenu(p, 4, 'Freeze upto current row');
  },
  (p) => rowMenu(p, 2, 'Insert 1 rows above'),
  (p) => rowMenu(p, 2, 'Insert 1 rows above'),
  (snap) => expectColumn(snap, ['1', null, null, '2', '3', '4', '5', '6']),
);

export const CONCURRENCY: Scenario[] = [
  CON_01,
  CON_02,
  CON_03,
  CON_04,
  CON_05,
  CON_06,
  CON_07,
  CON_09,
];
