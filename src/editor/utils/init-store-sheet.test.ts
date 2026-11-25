import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { readStoreFormat } from '../../sheet-store';
import { initNewStoreSheet } from './init-store-sheet';

describe('initNewStoreSheet', () => {
  it('creates a v2 sheet in an empty doc', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1')).toBe(true);
    expect(readStoreFormat(doc, 'd1')).toBe(2);
    expect(doc.getArray('d1').length).toBe(0);
  });

  it('leaves a doc that already holds a v1 sheet', () => {
    const doc = new Y.Doc();
    doc.getArray('d1').push([new Y.Map()]);
    expect(initNewStoreSheet(doc, 'd1')).toBe(false);
    expect(readStoreFormat(doc, 'd1')).toBe(1);
  });

  it('runs once: a second call on the same doc does nothing', () => {
    const doc = new Y.Doc();
    initNewStoreSheet(doc, 'd1');
    const before = Y.encodeStateVector(doc);
    expect(initNewStoreSheet(doc, 'd1')).toBe(false);
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });
});

describe('initNewStoreSheet before IndexedDB has replayed', () => {
  it('leaves the doc alone: IndexedDB may still hold a v1 sheet', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1', false)).toBe(false);
    expect(readStoreFormat(doc, 'd1')).toBe(1);
    expect(doc.share.has('d1/meta')).toBe(false);
  });

  it('creates the sheet once it has', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1', true)).toBe(true);
    expect(readStoreFormat(doc, 'd1')).toBe(2);
  });
});
