import { test, expect } from '@playwright/test';
import { isSettled, sameSheets } from './settle';
import { stillOnline } from './session';
import type { Snapshot } from '../read/types';

const snap = (cells: Snapshot['tabs'][number]['cells']): Snapshot => ({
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
const marker = [{ tab: 'Sheet1', cell: 'H1', text: 'sync-1' }];

test('two empty windows are not settled before the marker arrives', () => {
  expect(isSettled(snap({}), snap({}), marker)).toBe(false);
});

test('equal windows that both show the marker are settled', () => {
  const s = snap({ H1: { text: 'sync-1', formula: null, value: 'sync-1' } });
  expect(isSettled(s, structuredClone(s), marker)).toBe(true);
});

test('the marker on one side only is not settled', () => {
  const s = snap({ H1: { text: 'sync-1', formula: null, value: 'sync-1' } });
  expect(isSettled(s, snap({}), marker)).toBe(false);
});

const both = [
  { tab: 'Sheet1', cell: 'H1', text: 'sync-a' },
  { tab: 'Sheet1', cell: 'H2', text: 'sync-b' },
];
const cell = (text: string) => ({ text, formula: null, value: text });

test('windows showing a marker from each side are settled', () => {
  const s = snap({ H1: cell('sync-a'), H2: cell('sync-b') });
  expect(isSettled(s, structuredClone(s), both)).toBe(true);
});

test('an edit from one side that never arrived anywhere keeps them unsettled', () => {
  const s = snap({ H1: cell('sync-a') });
  expect(isSettled(s, structuredClone(s), both)).toBe(false);
});

test('a marker counts on whichever tab holds it, so renamed or replaced tabs still settle', () => {
  const tab = (name: string, z1: string | null): Snapshot['tabs'][number] => ({
    name,
    hidden: false,
    cells: z1 ? { Z1: { text: z1, formula: null, value: z1 } } : {},
    merges: [],
    hiddenRows: [],
    hiddenCols: [],
    rowHeights: {},
    colWidths: {},
    frozen: null,
  });
  const s: Snapshot = { tabs: [tab('Data', null), tab('Alpha', 'sync-a')] };
  expect(isSettled(s, s, [{ tab: 'Sheet1', cell: 'Z1', text: 'sync-a' }])).toBe(
    true,
  );
  expect(isSettled(s, s, [{ tab: 'Sheet1', cell: 'Z1', text: 'sync-b' }])).toBe(
    false,
  );
});

test('comment markers do not stop two windows from settling (threads stay in the window that wrote them)', () => {
  const s = (style?: string): Snapshot => ({
    tabs: [
      {
        name: 'Sheet1',
        hidden: false,
        cells: {
          A4: {
            text: '3',
            formula: null,
            value: 3,
            ...(style ? { style } : {}),
          },
          Z1: { text: 'sync-a', formula: null, value: 'sync-a' },
        },
        merges: [],
        hiddenRows: [],
        hiddenCols: [],
        rowHeights: {},
        colWidths: {},
        frozen: null,
      },
    ],
  });
  expect(
    isSettled(s('{"ps":"comment"}'), s(), [
      { tab: 'Sheet1', cell: 'Z1', text: 'sync-a' },
    ]),
  ).toBe(true);
});

test('a window whose collaboration still reads ready has not gone offline', () => {
  expect(
    stillOnline([
      ['a', 'reconnecting'],
      ['b', 'ready'],
    ]),
  ).toBe('b');
  expect(
    stillOnline([
      ['a', 'reconnecting'],
      ['b', 'connecting'],
    ]),
  ).toBeUndefined();
});

test('two windows show the same sheet when their cells agree', () => {
  const a = snap({ A1: cell('x') });
  expect(sameSheets(a, snap({ A1: cell('x') }))).toBe(true);
  expect(sameSheets(a, snap({ A1: cell('y') }))).toBe(false);
});
