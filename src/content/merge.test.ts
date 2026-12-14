import { fromUint8Array, toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { mergeDsheetUpdates } from '../content';
import { fingerprintFromUpdate } from '../editor/utils/content-fingerprint';
import { getDsheetStateVector } from '../persistence';
import { createSheetStore } from '../sheet-store/store';
import {
  V1_ROOT,
  filledV1,
  filledV2,
  freshV1,
  jsonOf,
  v2Doc,
  withoutBase,
} from './testing/fixtures';

const invalid = {
  status: 'invalid',
  content: null,
  stateVector: null,
  fingerprint: null,
};

/** A filled v2 sheet, and what a second cell written through the store adds. */
function edited() {
  const doc = v2Doc(V1_ROOT, true);
  const base = Y.encodeStateAsUpdate(doc);
  const before = Y.encodeStateVector(doc);
  const store = createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });
  store.apply([
    {
      op: 'setCells',
      tab: 'T',
      cells: [{ row: 'r1', col: 'c1', content: { v: 2, m: '2' } }],
    },
  ]);
  store.destroy();
  const full = Y.encodeStateAsUpdate(doc);
  const diff = Y.encodeStateAsUpdate(doc, before);
  doc.destroy();
  return { base, full, diff };
}

describe('mergeDsheetUpdates', () => {
  it('holds what Y.mergeUpdates holds', () => {
    const { base, full } = edited();
    const out = mergeDsheetUpdates([base, fromUint8Array(full)]);
    expect(out.status).toBe('ok');
    const content = out.content as string;
    expect(jsonOf(toUint8Array(content))).toEqual(
      jsonOf(Y.mergeUpdates([base, full])),
    );
    expect(jsonOf(toUint8Array(content))).toEqual(jsonOf(full));
    expect(out.fingerprint).toBe(fingerprintFromUpdate(toUint8Array(content)));
    expect(out.stateVector).toBe(getDsheetStateVector(content));
  });

  it('does not depend on the order of an update and its base', () => {
    const { base, full, diff } = edited();
    for (const order of [
      [base, diff],
      [diff, base],
    ]) {
      const out = mergeDsheetUpdates(order);
      expect(jsonOf(toUint8Array(out.content as string))).toEqual(jsonOf(full));
    }
  });

  it('keeps the original structs of a v1 sheet', () => {
    const input = filledV1();
    const out = mergeDsheetUpdates([input, input]);
    const content = toUint8Array(out.content as string);
    expect(jsonOf(content)).toEqual(jsonOf(input));
    expect(out.stateVector).toBe(getDsheetStateVector(fromUint8Array(input)));
  });

  it.each([
    ['a bad member after a good one', [filledV2(), 'bm90LXlqcw==']],
    ['a bad member before a good one', ['gz1:H4sIAAAA', filledV2()]],
    ['truncated bytes', [freshV1(), filledV2().slice(0, 20)]],
    ['an empty string', [filledV2(), '']],
  ])('returns no partial merge for %s', (_, updates) => {
    expect(mergeDsheetUpdates(updates)).toEqual(invalid);
  });

  it.each(['adds', 'deletes'] as const)(
    'is invalid when an update that %s misses its base',
    (kind) => {
      const parts = withoutBase();
      expect(mergeDsheetUpdates([parts[kind]])).toEqual(invalid);
      expect(mergeDsheetUpdates([parts[kind], filledV2()])).toEqual(invalid);
      expect(mergeDsheetUpdates([parts[kind], parts.full]).status).toBe('ok');
    },
  );

  it('is invalid for an empty list', () => {
    expect(mergeDsheetUpdates([])).toEqual(invalid);
  });

  it('leaves its inputs alone', () => {
    const { base, full } = edited();
    const copies = [base.slice(), full.slice()];
    mergeDsheetUpdates([base, full]);
    expect([base, full]).toEqual(copies);
  });
});
