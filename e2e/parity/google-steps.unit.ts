import { test, expect } from '@playwright/test';
import { columnBlock, googleActions } from './google-steps';
import type { ParityStep } from './model';

test('a type step goes through the API unless it asks for the UI', () => {
  expect(googleActions({ do: 'type', at: 'A1', text: '5%' })).toEqual([
    { kind: 'api-type', at: 'A1', text: '5%' },
  ]);
  expect(
    googleActions({ do: 'type', at: 'A1', text: '5%', drive: 'api' }),
  ).toEqual([{ kind: 'api-type', at: 'A1', text: '5%' }]);
  expect(
    googleActions({ do: 'type', at: 'A1', text: '5%', drive: 'ui' }),
  ).toEqual([{ kind: 'ui-type', at: 'A1', text: '5%' }]);
});

test('every format kind maps to a UI format action', () => {
  for (const kind of [
    'percent',
    'currency',
    'decimal+',
    'decimal-',
    'number',
    'plain',
    'date',
    'clear-format',
  ] as const)
    expect(googleActions({ do: 'format', at: 'B2', kind })).toEqual([
      { kind: 'format', at: 'B2', fmt: kind },
    ]);
});

test('fill, copy, paste and edit map one to one, paste defaulting to normal', () => {
  expect(googleActions({ do: 'fill', from: 'A1:A2', to: 'A6' })).toEqual([
    { kind: 'fill', from: 'A1:A2', to: 'A6' },
  ]);
  expect(googleActions({ do: 'copy', at: 'A1:B2' })).toEqual([
    { kind: 'copy', at: 'A1:B2' },
  ]);
  expect(googleActions({ do: 'paste', at: 'D1' })).toEqual([
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
  expect(googleActions({ do: 'paste', at: 'D1', mode: 'values' })).toEqual([
    { kind: 'paste', at: 'D1', mode: 'values' },
  ]);
  expect(googleActions({ do: 'edit', at: 'C3' })).toEqual([
    { kind: 'edit', at: 'C3' },
  ]);
});

test('a cross-paste copies and pastes natively at the source, pastes across', () => {
  const step = (from: 'dsheet' | 'gsheets'): ParityStep => ({
    do: 'cross-paste',
    from,
    range: 'A1:B2',
    to: 'D1',
  });
  expect(googleActions(step('gsheets'))).toEqual([
    { kind: 'copy', at: 'A1:B2' },
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
  expect(googleActions(step('dsheet'))).toEqual([
    { kind: 'paste', at: 'D1', mode: 'normal' },
  ]);
});

test('a custom format carries its pattern and refuses to go without one', () => {
  expect(
    googleActions({ do: 'format', at: 'A1', kind: 'custom', pattern: '0000' }),
  ).toEqual([{ kind: 'format', at: 'A1', fmt: 'custom', pattern: '0000' }]);
  expect(() =>
    googleActions({ do: 'format', at: 'A1', kind: 'custom' }),
  ).toThrow('a custom format needs a pattern');
});

test('undo and redo repeat as many times as asked, once by default', () => {
  expect(googleActions({ do: 'undo' })).toEqual([{ kind: 'undo', times: 1 }]);
  expect(googleActions({ do: 'redo', times: 2 })).toEqual([
    { kind: 'redo', times: 2 },
  ]);
  expect(() => googleActions({ do: 'redo', times: 0 })).toThrow(
    'times must be a whole number from 1 to 50',
  );
});

test('a dirty start goes through the API, not the UI', () => {
  const start = { kind: 'freeze', rows: 1 } as const;
  expect(googleActions({ do: 'dirty', start })).toEqual([
    { kind: 'dirty', start },
  ]);
});

test('every paste mode keeps its name', () => {
  for (const mode of [
    'format',
    'formula',
    'transpose',
    'column-widths',
  ] as const)
    expect(googleActions({ do: 'paste', at: 'A1', mode })).toEqual([
      { kind: 'paste', at: 'A1', mode },
    ]);
});

test('a type-column step is one API write on Google, or one keyboard entry per cell with drive ui', () => {
  const step: ParityStep = {
    do: 'type-column',
    at: 'C3',
    texts: ['a', null, '=1+1'],
  };
  expect(googleActions(step)).toEqual([
    { kind: 'api-type-column', at: 'C3', texts: ['a', null, '=1+1'] },
  ]);
  expect(googleActions({ ...step, drive: 'ui' })).toEqual([
    { kind: 'ui-type', at: 'C3', text: 'a' },
    { kind: 'ui-type', at: 'C5', text: '=1+1' },
  ]);
});

test('the API range of a column block covers its rows, blanks written as empty text', () => {
  expect(columnBlock('C3', ['a', null, 'b'])).toEqual({
    range: 'C3:C5',
    values: [['a'], [''], ['b']],
  });
  expect(() => columnBlock('3:3', ['a'])).toThrow();
});
