import { test, expect } from '@playwright/test';
import { MENU } from './ui';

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
