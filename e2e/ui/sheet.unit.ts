import { test, expect } from '@playwright/test';
import { arrowPresses, holdsTyped } from './sheet';

test('a typed formula must be stored exactly', () => {
  expect(holdsTyped({ f: '=C1*2', v: 18 }, '=C1*2')).toBe(true);
  expect(holdsTyped({ f: '=1*2', v: 2 }, '=C1*2')).toBe(false);
});

test('a typed value must show or store exactly what was typed', () => {
  expect(holdsTyped({ v: 'hello', m: 'hello' }, 'hello')).toBe(true);
  expect(holdsTyped({ v: 9, m: '9' }, '9')).toBe(true);
  expect(holdsTyped({ v: 'helo', m: 'helo' }, 'hello')).toBe(false);
  expect(holdsTyped(null, 'hello')).toBe(false);
});

test('a value the engine reformats only has to land when not exact', () => {
  expect(holdsTyped({ v: 46024, m: '2026-01-02' }, '1/2/2026', false)).toBe(
    true,
  );
  expect(holdsTyped({ v: null, m: '' }, '1/2/2026', false)).toBe(false);
});

test('arrow presses to a cell skip the hidden rows or columns before it', () => {
  expect(arrowPresses(25, [])).toBe(25);
  expect(arrowPresses(25, [2, 4])).toBe(23);
  expect(arrowPresses(3, [5])).toBe(3);
  expect(() => arrowPresses(4, [4])).toThrow('hidden');
});
