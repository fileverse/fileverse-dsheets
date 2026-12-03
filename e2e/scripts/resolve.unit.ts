import { test, expect } from '@playwright/test';
import { targetDirName } from './resolve';

test('each target name and commit gets its own directory, a dirty build its own too', () => {
  expect(targetDirName('main', 'abc1234', false)).toBe('main-abc1234');
  expect(targetDirName('branch', 'abc1234', false)).toBe('branch-abc1234');
  expect(targetDirName('branch', 'abc1234', true)).toBe('branch-abc1234-dirty');
});
