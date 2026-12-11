import { describe, expect, it } from 'vitest';
import { PositionIndex } from './position-index';

describe('PositionIndex', () => {
  it('finds a row or column by position and by ID', () => {
    const index = new PositionIndex();
    index.setOrder('T', 'rows', ['a', 'b', 'c']);
    index.setOrder('T', 'cols', ['x', 'y']);
    expect(index.idAt('T', 'rows', 1)).toBe('b');
    expect(index.indexOf('T', 'cols', 'y')).toBe(1);
    expect(index.idAt('T', 'rows', 3)).toBeNull();
    expect(index.indexOf('T', 'rows', 'z')).toBe(-1);
    expect(index.indexOf('U', 'rows', 'a')).toBe(-1);
  });

  it('follows a new order', () => {
    const index = new PositionIndex();
    index.setOrder('T', 'rows', ['a', 'b', 'c']);
    index.setOrder('T', 'rows', ['c', 'a']);
    expect(index.indexOf('T', 'rows', 'c')).toBe(0);
    expect(index.indexOf('T', 'rows', 'b')).toBe(-1);
  });

  it('gives a formula resolver over the orders and tab names', () => {
    const index = new PositionIndex();
    index.setOrder('T', 'rows', ['a', 'b']);
    index.setOrder('T', 'cols', ['x']);
    const resolver = index.resolver([{ id: 'T', name: 'Sheet1' }]);
    expect(resolver.tabIdByName('Sheet1')).toBe('T');
    expect(resolver.idAt('T', 'rows', 1)).toBe('b');
    expect(resolver.indexOf('T', 'cols', 'x')).toBe(0);
  });
});

describe('PositionIndex from sheets', () => {
  it('reads the orders the sheets carry and reuses the map of an unchanged list', () => {
    const rows = ['a', 'b'];
    const sheets = [{ id: 'T', name: 'S', rowIds: rows, colIds: ['x'] }];
    const one = PositionIndex.fromSheets(sheets as never);
    expect(one.indexOf('T', 'rows', 'b')).toBe(1);
    expect(one.idAt('T', 'cols', 0)).toBe('x');
    const two = PositionIndex.fromSheets([{ ...sheets[0] }] as never);
    expect(two.indexOf('T', 'rows', 'a')).toBe(0);
  });
});
