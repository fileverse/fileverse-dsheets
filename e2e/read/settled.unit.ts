import { test, expect } from '@playwright/test';
import { isQuiet, nextQuiet } from './settled';

test('a sheet is settled once its snapshot has not changed for the quiet time', () => {
  let q = nextQuiet(null, 'a', 0);
  expect(isQuiet(q, 500, 600)).toBe(false);
  q = nextQuiet(q, 'a', 700);
  expect(isQuiet(q, 700, 600)).toBe(true);
  q = nextQuiet(q, 'b', 800);
  expect(q.since).toBe(800);
  expect(isQuiet(q, 1000, 600)).toBe(false);
});
