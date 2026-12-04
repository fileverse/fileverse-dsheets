import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { filledV1, V1_ROOT } from '../../content/testing/fixtures';
import { richMigrated, RICH_ROOT } from '../../content/testing/rich-fixtures';
import { readBootstrapSheets } from './bootstrap-sheets';

const docOf = (bytes: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, bytes);
  return doc;
};

describe('the sheets the editor starts from', () => {
  it('reads the v1 array of a v1 sheet', () => {
    const sheets = readBootstrapSheets(docOf(filledV1()), V1_ROOT, 'v1');
    expect(sheets.map((s) => s.name)).toEqual(['Sheet1']);
  });

  it.each(['store', 'locked'] as const)(
    'gives none of the old v1 content of a migrated sheet in %s mode, and writes nothing',
    (mode) => {
      const doc = docOf(richMigrated());
      const before = Y.encodeStateAsUpdate(doc);
      expect(readBootstrapSheets(doc, RICH_ROOT, mode)).toEqual([]);
      expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    },
  );
});
