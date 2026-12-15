import { describe, expect, it } from 'vitest';
import { resolveFormat } from './format-index';
import { orderFromIds } from './order';
import { resultsEqual } from './results';

describe('results', () => {
  it('compares numbers with a relative 1e-12 tolerance and the rest exactly, ignoring m', () => {
    expect(resultsEqual({ v: 0.1 + 0.2 }, { v: 0.3 })).toBe(true);
    expect(resultsEqual({ v: 1e20 }, { v: 1e20 + 1e5 })).toBe(true);
    expect(resultsEqual({ v: 1 }, { v: 1.000001 })).toBe(false);
    expect(resultsEqual({ v: '#DIV/0!' }, { v: '#DIV/0!', m: 'x' })).toBe(true);
    expect(resultsEqual({ v: 'a' }, { v: 'A' })).toBe(false);
    expect(resultsEqual({ v: true }, { v: 1 })).toBe(false);
    expect(resultsEqual(null, undefined)).toBe(true);
  });

  it('compares a crypto unit, which the number alone does not hold', () => {
    const eth = { v: 12, m: '12.00 ETH' };
    expect(resultsEqual(eth, { v: 12, m: '12.00 ETH' })).toBe(true);
    expect(resultsEqual(eth, { v: 12, m: '12.00 BTC' })).toBe(false);
    expect(resultsEqual(eth, { v: 12, m: '12' })).toBe(false);
    expect(resultsEqual(eth, { v: 12 })).toBe(false);
  });
});

describe('resolveFormat', () => {
  const rows = orderFromIds(['a', 'b']);
  const cols = orderFromIds(['x', 'y']);
  it("uses the cell's own keys first, then ranges by seq and ID", () => {
    const ranges = {
      low: {
        range: { kind: 'all' as const },
        kind: 'format' as const,
        props: { fc: 'low', bl: 1 },
        seq: 1,
      },
      high: {
        range: { kind: 'rows' as const, r1: 'a', r2: 'a' },
        kind: 'format' as const,
        props: { fc: 'high' },
        seq: 2,
      },
      border: {
        range: { kind: 'all' as const },
        kind: 'border' as const,
        props: { b: 1 },
        seq: 9,
      },
    };
    expect(resolveFormat(rows, cols, ranges, { row: 'a', col: 'x' })).toEqual({
      fc: 'high',
      bl: 1,
    });
    expect(
      resolveFormat(rows, cols, ranges, {
        row: 'b',
        col: 'x',
        format: { fc: 'own' },
      }),
    ).toEqual({ fc: 'own', bl: 1 });
    expect(
      resolveFormat(rows, cols, ranges, { row: 'a', col: 'x' }, 'border'),
    ).toEqual({ b: 1 });
  });
});
