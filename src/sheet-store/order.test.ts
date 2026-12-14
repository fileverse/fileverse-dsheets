import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { deleteRawPositions, orderFromIds, previousSurvivors } from './order';

describe('previousSurvivors', () => {
  const visible = orderFromIds(['a', 'b', 'c', 'd', 'e']);

  it('names the nearest ID before each removed one that stays', () => {
    const survivors = previousSurvivors(visible, new Set(['d', 'b', 'c']));
    expect(Object.fromEntries(survivors)).toEqual({ b: 'a', c: 'a', d: 'a' });
  });

  it('gives null at the start, and nothing for an unknown ID', () => {
    const survivors = previousSurvivors(visible, new Set(['a', 'e', 'x']));
    expect(Object.fromEntries(survivors)).toEqual({ a: null, e: 'd' });
  });
});

describe('deleteRawPositions', () => {
  it('deletes exactly the positions given, in any order', () => {
    const items = Array.from({ length: 12 }, (_, i) => `r${i}`);
    for (const positions of [
      [],
      [0],
      [11],
      [3, 1, 2],
      [0, 1, 5, 7, 8, 11],
      items.map((_, i) => i),
    ]) {
      const raw = new Y.Doc().getArray<string>('rows');
      raw.push(items);
      deleteRawPositions(raw, positions);
      expect(raw.toArray()).toEqual(
        items.filter((_, i) => !positions.includes(i)),
      );
    }
  });
});
