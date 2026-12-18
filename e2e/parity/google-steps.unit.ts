import { test, expect } from '@playwright/test';
import { googleActions } from './google-steps';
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
