import { test, expect } from '@playwright/test';
import { columnLetter, noDsheetControl } from './dsheet-dirty';

test('a count of columns names the last of them', () => {
  expect(columnLetter(1)).toBe('A');
  expect(columnLetter(26)).toBe('Z');
  expect(columnLetter(27)).toBe('AA');
  expect(columnLetter(52)).toBe('AZ');
});

test('a missing control stops with a message that names it', () => {
  expect(() => noDsheetControl('custom number formats')).toThrow(
    'dSheet has no control for custom number formats',
  );
});
