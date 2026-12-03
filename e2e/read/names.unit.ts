import { test, expect } from '@playwright/test';
import { namesOf } from './names';

test('named ranges read by tab name and cell names, without ids, sorted', () => {
  const sheets = [
    { id: 'id-1', name: 'Sheet1' },
    { id: 'id-2', name: 'Data' },
  ];
  expect(
    namesOf(
      [
        {
          id: 'n2',
          name: 'Rate',
          sheetId: 'id-2',
          scope: 'workbook',
          range: { row: [0, 0], column: [2, 2] },
        },
        {
          id: 'n1',
          name: 'Pair',
          sheetId: 'id-1',
          scope: 'workbook',
          range: { row: [0, 1], column: [0, 0] },
        },
      ],
      sheets,
    ),
  ).toEqual(['Pair=Sheet1!A1:A2', 'Rate=Data!C1']);
});
