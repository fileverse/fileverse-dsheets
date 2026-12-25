import { test, expect } from '@playwright/test';
import { arrowPresses, holdsTyped, nudges, splitFirstKey } from './sheet';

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

// A typed link is held as rich text: the cell has no v or m, its text is in ct.s.
test('a typed link, held as rich text, counts as typed', () => {
  const link = { ct: { t: 'inlineStr', s: [{ v: 'www.example.com' }] } };
  expect(holdsTyped(link, 'www.example.com')).toBe(true);
  expect(holdsTyped(link, 'www.example.com', false)).toBe(true);
  expect(holdsTyped(link, 'example.org')).toBe(false);
  expect(
    holdsTyped({ ct: { s: [{ v: 'www.' }, { v: 'example.com' }] } }, 'www.example.com'),
  ).toBe(true);
  expect(holdsTyped({ ct: { s: [] } }, 'x', false)).toBe(false);
});

test('arrow presses to a cell skip the hidden rows or columns before it', () => {
  expect(arrowPresses(25, [])).toBe(25);
  expect(arrowPresses(25, [2, 4])).toBe(23);
  expect(arrowPresses(3, [5])).toBe(3);
  expect(() => arrowPresses(4, [4])).toThrow('hidden');
});

test('nudges step from the landing cell toward the target', () => {
  expect(nudges({ r: 0, c: 26 }, { r: 0, c: 25 })).toEqual(['ArrowLeft']);
  expect(nudges({ r: 2, c: 1 }, { r: 0, c: 3 })).toEqual([
    'ArrowRight',
    'ArrowRight',
    'ArrowUp',
    'ArrowUp',
  ]);
  expect(nudges({ r: 1, c: 1 }, { r: 1, c: 1 })).toEqual([]);
});

test('a first character no US keyboard has is sent as its own key', () => {
  expect(splitFirstKey('£5')).toEqual({ key: '£', rest: '5' });
  expect(splitFirstKey('€5')).toEqual({ key: '€', rest: '5' });
  expect(splitFirstKey('$5')).toEqual({ key: null, rest: '$5' });
  expect(splitFirstKey('5£')).toEqual({ key: null, rest: '5£' });
  expect(splitFirstKey('')).toEqual({ key: null, rest: '' });
});
