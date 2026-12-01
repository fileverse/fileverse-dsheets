import { describe, expect, it } from 'vitest';
import {
  isValidAxisId,
  isValidTabId,
  migratedAxisId,
  newColId,
  newRowId,
  newTabId,
} from './ids';
import { parseTypeName, tabTypeName, workbookTypeName } from './layout';

describe('IDs and type names', () => {
  it('makes base62 row IDs of 10 characters and column IDs of 6', () => {
    const rows = new Set(Array.from({ length: 2000 }, newRowId));
    expect(rows.size).toBe(2000);
    for (const id of rows) expect(id).toMatch(/^[0-9A-Za-z]{10}$/);
    expect(newColId()).toMatch(/^[0-9A-Za-z]{6}$/);
    expect(migratedAxisId(12)).toBe('m_12');
  });

  it('rejects tab IDs with / or : and axis IDs with :', () => {
    expect(isValidTabId('3f1c-uuid')).toBe(true);
    expect(isValidTabId('a/b')).toBe(false);
    expect(isValidTabId('a:b')).toBe(false);
    expect(isValidTabId('')).toBe(false);
    expect(isValidTabId(7)).toBe(false);
    expect(isValidAxisId('r:1')).toBe(false);
  });

  it('parses the names it builds', () => {
    expect(parseTypeName('S', workbookTypeName('S', 'tabOrder'))).toEqual({
      tab: null,
      name: 'tabOrder',
    });
    expect(parseTypeName('S', tabTypeName('S', 'T1', 'cells'))).toEqual({
      tab: 'T1',
      name: 'cells',
    });
    expect(parseTypeName('S', 'S')).toBeNull();
    expect(parseTypeName('S', 'other/meta')).toBeNull();
  });

  it('makes short tab IDs: t plus 12 hex characters, valid in type names', () => {
    const tabs = new Set(Array.from({ length: 2000 }, newTabId));
    expect(tabs.size).toBe(2000);
    for (const id of tabs) {
      expect(id).toMatch(/^t[0-9a-f]{12}$/);
      expect(isValidTabId(id)).toBe(true);
    }
  });
});
