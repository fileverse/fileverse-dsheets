// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildWorkbookFile } from './xlsx-build';
import { dumpXlsx } from './testing/xlsx-dump';
import type { Sheet } from '../../sheet-engine/core/types';

// A cell converted to crypto keeps the fiat amount in `v` and shows the
// crypto amount in `m`.
const converted = {
  v: '15000',
  m: '6.00 ETH',
  ct: { fa: '0.00 "ETH"', t: 'n' },
  baseValue: 15000,
  baseCurrencyPrice: 2500,
};
// Typed as ETH1.5: `v` is the crypto amount, `m` is rounded.
const typed = { v: 1.5, m: '2 ETH', ct: { fa: '0 "ETH"', t: 'n' } };
const formula = {
  v: '24.00 ETH',
  m: '24.00 ETH',
  f: '=A1*4',
  ct: { fa: 'General', t: 's' },
};
const text = { v: 'SOLD OUT', m: 'SOLD OUT', ct: { fa: '@', t: 's' } };

const cells = [converted, typed, formula, text];

const exported = async (sheet: object) => {
  const file = await buildWorkbookFile(
    { sheets: [sheet as Sheet], definedNames: [] },
    'xlsx',
  );
  return (await dumpXlsx(file.data)).sheets[0].cells;
};

const shapes = [
  ['data', () => ({ data: [cells.map((cell) => ({ ...cell }))] })] as const,
  [
    'celldata',
    () => ({
      celldata: cells.map((cell, c) => ({ r: 0, c, v: { ...cell } })),
    }),
  ] as const,
];

describe('XLSX export of crypto cells', () => {
  for (const [shape, content] of shapes)
    it(`writes the amount each cell shows, from ${shape}`, async () => {
      const sheet = { id: 's1', name: 'Sheet1', ...content() };
      const out = await exported(sheet);

      expect(out.A1.value).toBe(6);
      expect(out.A1.numFmt).toBe('0.00 "ETH"');
      // A rounded display keeps the stored precision.
      expect(out.B1.value).toBe(1.5);
      expect(out.B1.numFmt).toBe('0 "ETH"');
      expect(out.C1.value).toMatchObject({ formula: 'A1*4', result: 24 });
      expect(out.C1.numFmt).toBe('0.00 "ETH"');
      expect(out.D1.value).toBe('SOLD OUT');
    });

  it('leaves the cells it was given as they were', async () => {
    const sheet = {
      id: 's1',
      name: 'Sheet1',
      data: [[{ ...converted }]],
    };
    await exported(sheet);
    expect(sheet.data[0][0]).toEqual(converted);
  });
});
