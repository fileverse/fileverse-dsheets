import { fromUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { inspectDsheetContent } from '../content';
import { computeHasContent } from './has-content';
import {
  V1_ROOT,
  emptyDocBytes,
  filledV1,
  filledV2,
  format3,
  freshV1,
  freshV2,
  mapsOnly,
  migrated,
  v2Doc,
  withoutBase,
} from './testing/fixtures';

const inspect = (content: Uint8Array | string) => inspectDsheetContent(content);
const one = (hasContent: boolean | null, format: number) => ({
  status: 'ok',
  roots: [{ root: V1_ROOT, format, hasContent }],
});

describe('inspectDsheetContent', () => {
  it('rejects what is not a Yjs update', () => {
    for (const bad of [
      '',
      'not base64!',
      'gz1:H4sIAAAA',
      'bm90LXlqcw==',
      filledV2().slice(0, 40),
    ])
      expect(inspect(bad)).toEqual({ status: 'invalid' });
  });

  it('reports a doc with no sheet as empty', () => {
    expect(inspect(emptyDocBytes())).toEqual({ status: 'empty' });
    expect(inspect(mapsOnly())).toEqual({ status: 'empty' });
  });

  it('reads a v1 sheet', () => {
    expect(inspect(freshV1())).toEqual(one(false, 1));
    expect(inspect(filledV1())).toEqual(one(true, 1));
  });

  it('reads a v2 sheet', () => {
    expect(inspect(freshV2())).toEqual(one(false, 2));
    expect(inspect(filledV2())).toEqual(one(true, 2));
  });

  it('reads a migrated sheet as one v2 root', () => {
    expect(inspect(migrated())).toEqual(one(true, 2));
  });

  it('does not judge a newer format', () => {
    expect(inspect(format3())).toEqual(one(null, 3));
  });

  it('accepts base64 and bytes alike', () => {
    expect(inspect(fromUint8Array(filledV2()))).toEqual(inspect(filledV2()));
  });

  it('lists two v1 roots, keeping prefix names apart', () => {
    const doc = new Y.Doc();
    doc.getArray('abc2').push([{ name: 'B' }]);
    doc.getArray('abc').push([{ name: 'A' }]);
    expect(inspect(Y.encodeStateAsUpdate(doc))).toEqual({
      status: 'ok',
      roots: [
        { root: 'abc', format: 1, hasContent: false },
        { root: 'abc2', format: 1, hasContent: false },
      ],
    });
  });

  it('keeps a root id that contains ":"', () => {
    expect(inspect(Y.encodeStateAsUpdate(v2Doc('a:b')))).toEqual({
      status: 'ok',
      roots: [{ root: 'a:b', format: 2, hasContent: false }],
    });
  });

  it('reports two v2 sheets in one doc as invalid', () => {
    const doc = v2Doc('one');
    const other = v2Doc('two');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    expect(inspect(Y.encodeStateAsUpdate(doc))).toEqual({ status: 'invalid' });
  });

  it('never calls tab types without a v2 root empty or v1', () => {
    const doc = new Y.Doc();
    doc.getArray('t/T/rows').push(['r0']);
    expect(inspect(Y.encodeStateAsUpdate(doc))).toEqual({ status: 'invalid' });
  });

  it.each(['adds', 'deletes'] as const)(
    'rejects an update that %s without its base',
    (kind) => {
      expect(inspect(withoutBase()[kind])).toEqual({ status: 'invalid' });
    },
  );

  it('leaves its input alone', () => {
    const input = filledV2();
    const copy = input.slice();
    inspect(input);
    expect(input).toEqual(copy);
  });
});

describe('computeHasContent on a format this build cannot read', () => {
  it('reports content, so the sheet is not taken for empty', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, format3());
    expect(computeHasContent(doc, V1_ROOT)).toBe(true);
  });
});
