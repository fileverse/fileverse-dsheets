import { describe, expect, it } from 'vitest';
import { cryptoResultUnit, parseCryptoShown, CryptoRead } from './crypto-unit';

const eth: CryptoRead = { denomination: 'ETH', decimals: 2 };
const btc: CryptoRead = { denomination: 'BTC', decimals: 4 };

const unitOf = (expression: string, reads: CryptoRead[]) => {
  const unit = cryptoResultUnit(expression, reads);
  return unit && `${unit.denomination}:${unit.decimals}`;
};

describe('parseCryptoShown', () => {
  it('reads a number followed by a unit', () => {
    expect(parseCryptoShown('9.00 ETH')).toEqual({
      amount: 9,
      denomination: 'ETH',
      decimals: 2,
    });
    expect(parseCryptoShown('-1,234 SOL')).toEqual({
      amount: -1234,
      denomination: 'SOL',
      decimals: 0,
    });
  });

  for (const shown of [
    'SOLD OUT',
    'METHOD A',
    '5 SOLDIERS',
    'ETH Price',
    'BTC 1.50',
    '9.00 ETH total',
    9,
    undefined,
  ])
    it(`finds no unit in ${JSON.stringify(shown)}`, () => {
      expect(parseCryptoShown(shown)).toBeNull();
    });
});

describe('cryptoResultUnit', () => {
  for (const [expression, reads, expected] of [
    ['A1', [eth], 'ETH:2'],
    ['-A1*2', [eth], 'ETH:2'],
    ['A1+A4', [eth, null], 'ETH:2'],
    ['(A1+A2)/2', [eth, eth], 'ETH:2'],
    ['A1*10%', [eth], 'ETH:2'],
    ["'My Sheet'!$A$1*2", [eth], 'ETH:2'],
    ['SUM(A1:A2)', [eth], 'ETH:2'],
    ['SUM(A4:A4)+A1', [null, eth], 'ETH:2'],
    ['A1+SUM(A4:A4)', [eth, null], 'ETH:2'],
    ['ROUND(A1,A2)', [eth, null], 'ETH:2'],
    ['ABS(Price)', [eth], 'ETH:2'],
    ['MAX(A1,B1)', [btc, btc], 'BTC:4'],
    ['A1/B1+A2', [eth, eth, eth], 'ETH:2'],
    // Ratios, squares, mixed units.
    ['A1/A2', [eth, eth], null],
    ['A1*A2', [eth, eth], null],
    ['A4/A1', [null, eth], null],
    ['A1+A3', [eth, btc], null],
    ['SUM(A1:A3)+A1', ['mixed', eth], null],
    // Anything that does not yield an amount.
    ['IF(A1>0,1,0)', [eth], null],
    ['LEN(A1)', [eth], null],
    ['COUNT(A1:A2)', [eth], null],
    ['A1>0', [eth], null],
    ['A1&"x"', [eth], null],
    ['A1^2', [eth], null],
    ['1+2', [], null],
    // Reads that do not line up with the formula give no unit.
    ['A1+A2', [eth], null],
    ['A1', [eth, eth], null],
  ] as [string, CryptoRead[], string | null][])
    it(`${expression} -> ${expected}`, () => {
      expect(unitOf(expression, reads)).toBe(expected);
    });
});
