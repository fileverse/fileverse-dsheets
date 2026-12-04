import { test, expect } from '@playwright/test';
import { rowHeaderY } from './rows';

test('a row header is found from the heights of the rows above it', () => {
  expect(rowHeaderY([19], 1)).toBe(9);
  expect(rowHeaderY([19, 19, 19], 2)).toBe(29);
  expect(rowHeaderY([30, 19], 2)).toBe(40);
});
