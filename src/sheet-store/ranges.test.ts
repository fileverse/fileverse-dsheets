import { describe, expect, it } from 'vitest';
import { orderFromIds } from './order';
import { rangeSpan, shrinkEnds, spansOverlap } from './ranges';

const rows = orderFromIds(['a', 'b', 'c', 'd', 'e']);

describe('range ends', () => {
  it('moves a deleted end inward to the nearest surviving row', () => {
    expect(shrinkEnds('b', 'd', rows, new Set(['d']))).toEqual({
      a: 'b',
      b: 'c',
    });
    expect(shrinkEnds('d', 'b', rows, new Set(['d', 'c']))).toEqual({
      a: 'b',
      b: 'b',
    });
    expect(shrinkEnds('b', 'd', rows, new Set(['b']))).toEqual({
      a: 'c',
      b: 'd',
    });
  });

  it('is unchanged when no end is deleted, and null when nothing survives', () => {
    expect(shrinkEnds('b', 'd', rows, new Set(['c']))).toBeUndefined();
    expect(shrinkEnds('b', 'c', rows, new Set(['b', 'c']))).toBeNull();
  });

  it('leaves a position past the last row alone', () => {
    expect(shrinkEnds('d', 20, rows, new Set(['d']))).toEqual({
      a: 'e',
      b: 20,
    });
  });

  it('spans and overlaps by display position', () => {
    const cols = orderFromIds(['x', 'y']);
    const one = rangeSpan(
      { kind: 'cells', r1: 'd', r2: 'b', c1: 'x', c2: 'x' },
      rows,
      cols,
    )!;
    expect(one).toEqual({ r: [1, 3], c: [0, 0] });
    const two = rangeSpan({ kind: 'rows', r1: 'e', r2: 'e' }, rows, cols)!;
    expect(spansOverlap(one, two)).toBe(false);
    expect(spansOverlap(one, rangeSpan({ kind: 'all' }, rows, cols)!)).toBe(
      true,
    );
    expect(
      rangeSpan({ kind: 'rows', r1: 'zz', r2: 'a' }, rows, cols),
    ).toBeNull();
  });
});
