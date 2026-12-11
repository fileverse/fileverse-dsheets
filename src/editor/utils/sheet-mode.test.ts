import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import { filledV2, V1_ROOT } from '../../content/testing/fixtures';
import { richMigrated, RICH_ROOT } from '../../content/testing/rich-fixtures';
import { readFormatVersion } from './format-gate';
import {
  sheetModeForFormat,
  shouldRenderSheet,
  subscribeSheetFormat,
  workbookWaitsForStore,
  type SheetMode,
} from './sheet-mode';

describe('sheetModeForFormat', () => {
  it.each([
    [1, 'v1'],
    [2, 'store'],
    [3, 'locked'],
  ])('format %i is %s', (format, mode) => {
    expect(sheetModeForFormat(format)).toBe(mode);
  });

  it('a migrated sheet, which keeps its v1 array, is a store sheet', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, richMigrated());
    expect(doc.getArray(RICH_ROOT).length).toBeGreaterThan(0);
    expect(sheetModeForFormat(readFormatVersion(doc, RICH_ROOT))).toBe('store');
  });
});

describe('subscribeSheetFormat', () => {
  it('reports a format that arrives later', () => {
    const doc = new Y.Doc();
    const onChange = vi.fn();
    subscribeSheetFormat(doc, V1_ROOT, onChange);
    Y.applyUpdate(doc, filledV2());
    expect(onChange).toHaveBeenCalled();
    expect(readFormatVersion(doc, V1_ROOT)).toBe(2);
  });

  it('is silent once unsubscribed', () => {
    const doc = new Y.Doc();
    const onChange = vi.fn();
    const stop = subscribeSheetFormat(doc, V1_ROOT, onChange);
    stop();
    doc.getMap(`${V1_ROOT}/meta`).set('format', 3);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('writes nothing into the doc', () => {
    const doc = new Y.Doc();
    const before = Y.encodeStateAsUpdate(doc);
    subscribeSheetFormat(doc, V1_ROOT, () => {})();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
  });
});

describe('shouldRenderSheet', () => {
  it.each<[SheetMode, boolean, number, boolean, boolean, boolean]>([
    // mode, storeLoaded, v1SheetCount, isNewSheet, createAsStore, expected
    ['store', true, 0, false, false, true],
    ['store', false, 3, true, false, false],
    ['v1', false, 1, false, true, true],
    ['v1', false, 0, true, false, true],
    ['v1', false, 0, true, true, false],
    ['v1', false, 0, false, false, false],
    ['locked', false, 3, true, false, false],
  ])(
    '%s, loaded %s, v1 sheets %i, new %s, creates v2 %s -> %s',
    (mode, storeLoaded, v1SheetCount, isNewSheet, createAsStore, expected) => {
      expect(
        shouldRenderSheet({
          mode,
          storeLoaded,
          v1SheetCount,
          isNewSheet,
          createAsStore,
        }),
      ).toBe(expected);
    },
  );
});

describe('workbookWaitsForStore', () => {
  it.each<[SheetMode, boolean, boolean]>([
    ['v1', false, false],
    ['store', false, true],
    ['store', true, false],
    ['locked', false, true],
  ])('%s, loaded %s -> %s', (mode, storeLoaded, expected) => {
    expect(workbookWaitsForStore(mode, storeLoaded)).toBe(expected);
  });
});
