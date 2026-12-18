import { test, expect } from '@playwright/test';
import { parityCase } from './model';

test('a case defaults to the create phase', () => {
  const c = parityCase({
    id: 'X-01',
    title: 't',
    ticket: 'TEC-1',
    steps: [{ do: 'type', at: 'A1', text: '5' }],
    read: ['A1'],
  });
  expect(c.phase).toBe('create');
});

test('an explicit phase is kept', () => {
  const c = parityCase({
    id: 'X-02',
    title: 't',
    ticket: 'TEC-1',
    phase: 'modify',
    steps: [],
    read: ['A1'],
  });
  expect(c.phase).toBe('modify');
});

import { dirtyLabel, pasteModes } from './model';

test('a dirty start has a readable label for the report', () => {
  expect(dirtyLabel({ kind: 'merge', at: 'A1:B2' })).toBe('merge A1:B2');
  expect(dirtyLabel({ kind: 'hide-row', row: 3 })).toBe('hide row 3');
  expect(dirtyLabel({ kind: 'hide-col', col: 'C' })).toBe('hide column C');
  expect(dirtyLabel({ kind: 'freeze', rows: 1, cols: 1 })).toBe(
    'freeze 1 row and 1 column',
  );
  expect(dirtyLabel({ kind: 'filter', at: 'A1:B5' })).toBe('filter A1:B5');
  expect(
    dirtyLabel({
      kind: 'rule',
      at: 'A1:A5',
      condition: 'Greater than',
      value: '5',
    }),
  ).toBe('rule Greater than 5 on A1:A5');
});

test('the paste modes are the ones both drivers must name', () => {
  expect(pasteModes).toEqual([
    'normal',
    'values',
    'edit',
    'format',
    'formula',
    'transpose',
    'column-widths',
  ]);
});

import { stepLabel } from './model';

test('every step has a label for the progress message', () => {
  expect(stepLabel({ do: 'type', at: 'A1', text: 'x' })).toBe('type A1');
  expect(stepLabel({ do: 'fill', from: 'A1', to: 'A5' })).toBe('fill A5');
  expect(stepLabel({ do: 'undo', times: 3 })).toBe('undo x3');
  expect(stepLabel({ do: 'redo' })).toBe('redo x1');
  expect(stepLabel({ do: 'dirty', start: { kind: 'hide-row', row: 2 } })).toBe(
    'dirty hide row 2',
  );
});
