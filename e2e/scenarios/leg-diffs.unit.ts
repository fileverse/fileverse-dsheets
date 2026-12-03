import { test, expect } from '@playwright/test';
import { legDiffs } from './leg-diffs';
import type { Snapshot } from '../read/types';

const snap = (text: string): Snapshot => ({
  tabs: [
    {
      name: 'Sheet1',
      hidden: false,
      cells: { C2: { text, formula: '=SUM(A1:A4)', value: text } },
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
    },
  ],
});

test('a reload loss that both sides show is not counted against the right side', () => {
  expect(
    legDiffs(
      { after: snap('15'), reloaded: snap('10') },
      { after: snap('15'), reloaded: snap('10') },
    ),
  ).toEqual([]);
  expect(
    legDiffs(
      { after: snap('10'), reloaded: snap('10') },
      { after: snap('15'), reloaded: snap('10') },
    ).map((d) => d.field),
  ).toEqual(['text', 'value', 'reload:text', 'reload:value']);
});

test('a difference that shows only after reload is labelled as such', () => {
  expect(
    legDiffs(
      { after: snap('5'), reloaded: snap('5') },
      { after: snap('5'), reloaded: snap('6') },
    ).map((d) => d.field),
  ).toEqual(['reloaded:text', 'reloaded:value', 'reload:text', 'reload:value']);
});

test('comment markers are compared before a reload only (the demo keeps comment threads in memory)', () => {
  const marked = (ps: boolean): Snapshot => ({
    tabs: [
      {
        name: 'Sheet1',
        hidden: false,
        cells: {
          A4: {
            text: '3',
            formula: null,
            value: 3,
            style: ps ? '{"tb":"1","ps":"comment"}' : '{"tb":"1"}',
          },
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
    legDiffs(
      { after: marked(true), reloaded: marked(true) },
      { after: marked(true), reloaded: marked(false) },
    ),
  ).toEqual([]);
  expect(
    legDiffs(
      { after: marked(true), reloaded: marked(true) },
      { after: marked(false), reloaded: marked(false) },
    ).map((d) => d.field),
  ).toEqual(['style']);
});
