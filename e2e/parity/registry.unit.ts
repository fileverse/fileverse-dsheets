import { test, expect } from '@playwright/test';
import { loadRegistry, parseRegistry } from './registry';

const HEAD = `| Case | Tab | Cell | Field | dSheet | Google | Class | Ref |
|--|--|--|--|--|--|--|--|
`;

test('rows parse, with JSON values so types stay exact', () => {
  const md =
    `# Registry\n\nSome prose | with a pipe.\n\n${HEAD}` +
    `| PCT-01 | Sheet1 | A1 | text | "5" | "5%" | bug | TEC-9001 |\n` +
    `| PCT-01 | Sheet1 | A2 | value | 5 | null | intended | users type percent as 0.05 |\n` +
    `| NUM-01 | Sheet1 | B3 | value | true | "TRUE" | google-only | Google reads TRUE as text |\n`;
  expect(parseRegistry(md)).toEqual([
    {
      case: 'PCT-01',
      tab: 'Sheet1',
      cell: 'A1',
      field: 'text',
      dsheet: '5',
      google: '5%',
      class: 'bug',
      ref: 'TEC-9001',
    },
    {
      case: 'PCT-01',
      tab: 'Sheet1',
      cell: 'A2',
      field: 'value',
      dsheet: 5,
      google: null,
      class: 'intended',
      ref: 'users type percent as 0.05',
    },
    {
      case: 'NUM-01',
      tab: 'Sheet1',
      cell: 'B3',
      field: 'value',
      dsheet: true,
      google: 'TRUE',
      class: 'google-only',
      ref: 'Google reads TRUE as text',
    },
  ]);
});

test('an escaped pipe belongs to the value', () => {
  const [row] = parseRegistry(
    `${HEAD}| C-1 | S | A1 | text | "a\\|b" | "a" | bug | TEC-1 |\n`,
  );
  expect(row.dsheet).toBe('a|b');
});

test('a document with no table gives no rows', () => {
  expect(parseRegistry('# nothing here\n')).toEqual([]);
  expect(parseRegistry(HEAD)).toEqual([]);
});

test('an unknown class is rejected, with its line', () => {
  expect(() =>
    parseRegistry(
      `${HEAD}| C-1 | S | A1 | text | "a" | "b" | maybe | TEC-1 |\n`,
    ),
  ).toThrow(/maybe/);
});

test('a row with an empty ref is rejected', () => {
  expect(() =>
    parseRegistry(`${HEAD}| C-1 | S | A1 | text | "a" | "b" | bug |   |\n`),
  ).toThrow(/ref/i);
});

test('a bad value, field or column count is rejected', () => {
  expect(() =>
    parseRegistry(`${HEAD}| C-1 | S | A1 | text | abc | "b" | bug | T |\n`),
  ).toThrow(/dSheet/);
  expect(() =>
    parseRegistry(`${HEAD}| C-1 | S | A1 | colour | "a" | "b" | bug | T |\n`),
  ).toThrow(/colour/);
  expect(() =>
    parseRegistry(`${HEAD}| C-1 | S | A1 | text | "a" | "b" | bug |\n`),
  ).toThrow(/columns/);
  expect(() =>
    parseRegistry(`${HEAD}| C-1 | S | A1 | text | {"a":1} | "b" | bug | T |\n`),
  ).toThrow(/dSheet/);
});

test('the checked-in PARITY.md parses', () => {
  expect(Array.isArray(loadRegistry())).toBe(true);
});

test('the edit field can be registered', () => {
  const rows = parseRegistry(
    '| Case | Tab | Cell | Field | dSheet | Google | Class | Ref |\n' +
      '|--|--|--|--|--|--|--|--|\n' +
      '| A | Sheet1 | A1 | edit | "0.05" | "5%" | bug | TEC-1 |',
  );
  expect(rows[0].field).toBe('edit');
});
