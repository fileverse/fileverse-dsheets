import { describe, expect, it } from 'vitest';
import { storeSheetIdSettings } from './store-tab-ids';

describe('storeSheetIdSettings', () => {
  it('gives no setting outside store mode, so the engine keeps its own IDs', () => {
    expect(storeSheetIdSettings(false)).toEqual({});
  });

  it('gives a generator of short tab IDs in store mode', () => {
    const { generateSheetId } = storeSheetIdSettings(true);
    const ids = new Set(Array.from({ length: 50 }, () => generateSheetId!()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^t[0-9a-f]{12}$/);
  });
});
