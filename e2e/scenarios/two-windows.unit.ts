import { test, expect } from '@playwright/test';
import { offSplitBlocked } from './two-windows';

test('a two-window leg whose store-off split did not run or settle is blocked, not passed', () => {
  expect(
    offSplitBlocked({ settled: false, blocked: 'collaboration status error' }),
  ).toBe('store-off split not compared: collaboration status error');
  expect(offSplitBlocked({ settled: false })).toBe(
    'store-off split not compared: v1 did not settle',
  );
  expect(offSplitBlocked({ settled: true })).toBeUndefined();
});
