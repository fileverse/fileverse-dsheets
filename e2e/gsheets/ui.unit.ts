import { test, expect } from '@playwright/test';
import { MENU, editorText, keySplit } from './ui';

// Menu entries as their text content reads: the sample sits right against the
// name, with or without a line break.
const ENTRIES = [
  'Automatic',
  'Plain text',
  'Number1,000.12',
  'Percent10.12%',
  'Scientific1.01E+03',
  'Date26/09/2008',
  'Time15:59:00',
  'Date time26/09/2008 15:59:00',
];

test('each format menu pattern picks exactly its own entry', () => {
  for (const [kind, want] of [
    ['number', 'Number1,000.12'],
    ['plain', 'Plain text'],
    ['date', 'Date26/09/2008'],
  ] as const) {
    expect(ENTRIES.filter((e) => MENU[kind]!.test(e))).toEqual([want]);
    const broken = ENTRIES.map((e) => e.replace(/(?<=[a-z])(?=\d)/, '\n'));
    expect(broken.filter((e) => MENU[kind]!.test(e))).toHaveLength(1);
  }
});

test('Google editor text drops the empty-editor placeholder and the trailing newline', () => {
  expect(editorText('\uFEFF')).toBe('');
  expect(editorText('\uFEFF\n')).toBe('');
  expect(editorText('clair\n')).toBe('clair');
  expect(editorText("'007")).toBe("'007");
  // a zero-width space is user content and stays
  expect(editorText('\u200b')).toBe('\u200b');
});

test('Google typing sends a first character no US keyboard has as its own key', () => {
  expect(keySplit('éclair')).toEqual({ key: 'é', rest: 'clair' });
  expect(keySplit('日本語')).toEqual({ key: '日', rest: '本語' });
  expect(keySplit('😀👍🏽')).toEqual({ key: '😀', rest: '👍🏽' });
  expect(keySplit('£5')).toEqual({ key: '£', rest: '5' });
  expect(keySplit('apple')).toEqual({ key: null, rest: 'apple' });
});
