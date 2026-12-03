import { test, expect } from '@playwright/test';
import { colCenterX } from './grid';

test('a column centre is found from the widths of the columns before it', () => {
  expect(colCenterX([104], 0)).toBe(52);
  expect(colCenterX([104, 104, 104], 2)).toBe(262);
  expect(colCenterX([150, 104], 1)).toBe(203);
});
