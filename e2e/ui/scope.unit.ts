import { test, expect } from '@playwright/test';
import { scopeOf, spanOf } from './scope';

test('a reference is a cell, a range, whole columns or whole rows', () => {
  expect(scopeOf('B2')).toBe('cell');
  expect(scopeOf('B2:C9')).toBe('range');
  expect(scopeOf('A:A')).toBe('columns');
  expect(scopeOf('B:D')).toBe('columns');
  expect(scopeOf('3:3')).toBe('rows');
  expect(scopeOf('2:10')).toBe('rows');
});

test('anything else is refused with its text', () => {
  for (const bad of ['', 'A', '1', 'A1:B', '1:B2', 'a1', 'A0', '0:1'])
    expect(() => scopeOf(bad), bad).toThrow(`Not an A1 reference: ${bad}`);
});

test('a span is zero based; whole rows and columns are open ended', () => {
  expect(spanOf('B2')).toEqual({ r1: 1, r2: 1, c1: 1, c2: 1 });
  expect(spanOf('C3:A1')).toEqual({ r1: 0, r2: 2, c1: 0, c2: 2 });
  expect(spanOf('A:B')).toEqual({ r1: 0, r2: Infinity, c1: 0, c2: 1 });
  expect(spanOf('2:3')).toEqual({ r1: 1, r2: 2, c1: 0, c2: Infinity });
  expect(spanOf('AA1')).toEqual({ r1: 0, r2: 0, c1: 26, c2: 26 });
});
