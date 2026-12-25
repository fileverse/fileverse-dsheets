import { describe, expect, it } from 'vitest';
import { isInCellLineBreakKey } from './keyboard-shortcut-utils';

const enter = (mods: Partial<KeyboardEvent> = {}) =>
  ({
    key: 'Enter',
    altKey: false,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    ...mods,
  }) as KeyboardEvent;

const sel = (row: number[], column: number[]) => ({ row, column });

describe('isInCellLineBreakKey', () => {
  const one = [sel([1, 1], [0, 0])];
  const range = [sel([1, 4], [0, 0])];

  it('Alt+Enter breaks the line whatever is selected', () => {
    expect(isInCellLineBreakKey(enter({ altKey: true }), one)).toBe(true);
    expect(isInCellLineBreakKey(enter({ altKey: true }), range)).toBe(true);
  });

  it('Cmd or Ctrl+Enter breaks the line when one cell is selected', () => {
    expect(isInCellLineBreakKey(enter({ metaKey: true }), one)).toBe(true);
    expect(isInCellLineBreakKey(enter({ ctrlKey: true }), one)).toBe(true);
  });

  it('Cmd+Enter is left to fill range when several cells are selected', () => {
    expect(isInCellLineBreakKey(enter({ metaKey: true }), range)).toBe(false);
    expect(
      isInCellLineBreakKey(enter({ metaKey: true }), [...one, ...one]),
    ).toBe(false);
  });

  it('counts a selected merged cell as one cell', () => {
    const merged = [sel([1, 2], [0, 1])];
    const cell = { mc: { r: 1, c: 0, rs: 2, cs: 2 } };
    expect(isInCellLineBreakKey(enter({ metaKey: true }), merged, cell)).toBe(
      true,
    );
    expect(isInCellLineBreakKey(enter({ metaKey: true }), range, cell)).toBe(
      false,
    );
  });

  it('plain Enter and Cmd+Shift+Enter do not break the line', () => {
    expect(isInCellLineBreakKey(enter(), one)).toBe(false);
    expect(
      isInCellLineBreakKey(enter({ metaKey: true, shiftKey: true }), one),
    ).toBe(false);
  });
});
