import { test, expect } from '@playwright/test';
import { EventLog } from './events';

test('a self-check counts only for the tab it names and after the given time', () => {
  const log = new EventLog();
  log.record('a', { type: 'self-check', tab: 't1', cells: 0 }, 100);
  expect(log.seen('a', 50, 'self-check', 't1')).toBe(true);
  expect(log.seen('a', 50, 'self-check')).toBe(true);
  expect(log.seen('a', 50, 'self-check', 't2')).toBe(false);
  expect(log.seen('a', 150, 'self-check', 't1')).toBe(false);
  expect(log.seen('b', 50, 'self-check')).toBe(false);
});
