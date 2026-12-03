import { test, expect } from '@playwright/test';

test('the unit project runs without a browser', () => {
  expect(1 + 1).toBe(2);
});
