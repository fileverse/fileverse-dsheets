import { test, expect } from '@playwright/test';
import { scenario, splitOf, type TwoWindowSplit } from './model';

const noop = async () => undefined;

test('a scenario without its own split runs in window A while B watches, and keeps the store-off comparison', async () => {
  const s = scenario('X-01', 'x', noop);
  expect(s.legs).toEqual(['prop-off', 'store-on', 'two-windows']);
  const split = splitOf(s);
  expect(split.a).toBe(s.steps);
  expect(split.order).toBe('a-then-b');
  expect(split.convergesInV1).toBe(true);
  const own: TwoWindowSplit = {
    a: noop,
    b: noop,
    order: 'parallel',
    convergesInV1: false,
    check: () => [],
  };
  expect(splitOf(scenario('X-02', 'x', noop, { twoWindows: own }))).toBe(own);
});

test('a split that does not converge in v1 must carry its own check', () => {
  // @ts-expect-error check is required when the split does not converge in v1
  const missing: TwoWindowSplit = {
    a: noop,
    b: noop,
    order: 'parallel',
    convergesInV1: false,
  };
  expect(missing.order).toBe('parallel');
});
