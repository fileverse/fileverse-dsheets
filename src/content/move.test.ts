import { toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { inspectDsheetContent, moveDsheetToRoot } from '../content';
import { createSheetStore } from '../sheet-store/store';
import { view } from '../sheet-store/testing';
import { watchV1Inbox } from '../sheet-store/v1/inbox';
import { migrateV1 } from '../sheet-store/v1/migrate';
import { cloneDoc, v1Doc } from '../sheet-store/v1/testing-v1';
import {
  V1_ROOT,
  emptyDocBytes,
  filledV1,
  filledV2,
  format3,
  freshV1,
  freshV2,
  jsonOf,
  migrated,
  v2Doc,
  withoutBase,
} from './testing/fixtures';

const TO = 'sheet';

function move(content: Uint8Array, from = V1_ROOT) {
  const out = moveDsheetToRoot(content, from, TO);
  if (!out.ok) throw new Error(out.reason);
  return toUint8Array(out.content);
}

/** The types of `update` that hold something: an emptied one is not carried over. */
const held = (update: Uint8Array) =>
  Object.fromEntries(
    Object.entries(jsonOf(update)).filter(
      ([, value]) => Object.keys(value as object).length > 0,
    ),
  );

const load = (update: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc;
};

/**
 * One v1 sheet migrated on two devices, each inserting rows and a column in its
 * own copy, then merged with no store open, so no clean-up has run.
 */
function migratedTwice(idA: number, idB: number) {
  const base = v1Doc([{ id: 'S1', name: 'Data', row: 6, column: 3 }]);
  const copies = [cloneDoc(base, idA), cloneDoc(base, idB)];
  const inserts = [
    [{ axis: 'rows' as const, after: 'm_2', ids: ['newA'] }],
    [
      { axis: 'rows' as const, after: 'm_4', ids: ['newB'] },
      { axis: 'cols' as const, after: null, ids: ['leftB'] },
    ],
  ];
  copies.forEach((doc, i) => {
    migrateV1(doc, V1_ROOT);
    const store = createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });
    store.apply(
      inserts[i].map((insert) => ({ op: 'insert', tab: 'S1', ...insert })),
    );
    store.destroy();
  });
  return Y.mergeUpdates(copies.map((doc) => Y.encodeStateAsUpdate(doc)));
}

describe('moveDsheetToRoot', () => {
  it('moves a v1 array and its siblings, dropping comment anchors', () => {
    const source = held(filledV1());
    expect(held(move(filledV1()))).toEqual({
      [TO]: source[V1_ROOT],
      [`${TO}:definedNames`]: source[`${V1_ROOT}:definedNames`],
    });
  });

  it('moves every v2 type but comment anchors, keeping IDs', () => {
    const doc = load(filledV2());
    doc.getMap(`${V1_ROOT}/commentAnchors`).set('c1', 'T:r0:c0');
    doc.getMap(`${V1_ROOT}/names`).set('n1', { name: 'Total' });
    const input = Y.encodeStateAsUpdate(doc);

    const expected = Object.fromEntries(
      Object.entries(held(input))
        .filter(([name]) => name !== `${V1_ROOT}/commentAnchors`)
        .map(([name, value]) => [
          name.startsWith('t/') ? name : name.replace(V1_ROOT, TO),
          value,
        ]),
    );
    const out = move(input);
    expect(held(out)).toEqual(expected);
    expect(Object.keys(expected)).toEqual(
      expect.arrayContaining(['t/T/cells', `${TO}/names`, `${TO}/tabOrder`]),
    );
    const store = createSheetStore(load(out), TO, { getFingerprint: () => '' });
    store.destroy();
  });

  it('moves only the v2 side of a migrated sheet', () => {
    const doc = load(move(migrated()));
    const names = [...doc.share.keys()];
    expect(
      names.every((n) => n.startsWith(`${TO}/`) || n.startsWith('t/')),
    ).toBe(true);
    const metaKeys = [...doc.getMap(`${TO}/meta`).keys()];
    expect(metaKeys.filter((k) => k.startsWith('v1'))).toEqual([]);
    expect(names).not.toContain(`${TO}/v1Handled`);

    const before = Y.encodeStateAsUpdate(doc);
    const skips: unknown[] = [];
    watchV1Inbox(doc, TO, { onSkip: (s) => skips.push(s) })();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    expect(skips).toEqual([]);
  });

  it.each([
    [50, 10],
    [10, 50],
  ])(
    'keeps inserted rows and columns in place on a sheet migrated by clients %i and %i',
    async (idA, idB) => {
      const doc = load(move(migratedTwice(idA, idB)));
      const store = createSheetStore(doc, TO, { getFingerprint: () => '' });
      const expected = {
        rows: ['m_0', 'm_1', 'm_2', 'newA', 'm_3', 'm_4', 'newB', 'm_5'],
        cols: ['leftB', 'm_0', 'm_1', 'm_2'],
      };
      const shown = await view(store, 'S1');
      expect({ rows: shown.rows, cols: shown.cols }).toEqual(expected);
      expect(doc.getArray('t/S1/rows').toArray()).toEqual(expected.rows);
      expect(doc.getArray('t/S1/cols').toArray()).toEqual(expected.cols);
    },
  );

  it.each([
    ['fresh v1', freshV1],
    ['filled v1', filledV1],
    ['fresh v2', freshV2],
    ['filled v2', filledV2],
    ['migrated', migrated],
  ])('keeps hasContent of a %s sheet', (_, make) => {
    const input = make();
    const source = inspectDsheetContent(input);
    if (source.status !== 'ok') throw new Error(source.status);
    expect(inspectDsheetContent(move(input))).toEqual({
      status: 'ok',
      roots: [{ ...source.roots[0], root: TO }],
    });
  });

  it.each([
    ['invalid', 'bm90LXlqcw==', V1_ROOT],
    ['invalid', withoutBase().adds, V1_ROOT],
    ['invalid', withoutBase().deletes, V1_ROOT],
    ['empty', emptyDocBytes(), V1_ROOT],
    ['no-such-root', filledV2(), 'other'],
    ['no-such-root', filledV1(), `${V1_ROOT}:definedNames`],
    ['unsupported-format', format3(), V1_ROOT],
  ])('reports %s', (reason, content, from) => {
    expect(moveDsheetToRoot(content, from, TO)).toEqual({ ok: false, reason });
  });

  it('takes nothing from a root whose name extends the source', () => {
    const doc = new Y.Doc();
    doc.getArray('abc').push([{ name: 'A' }]);
    doc.getArray('abc2').push([{ name: 'B' }]);
    doc.getMap('abc2:definedNames').set('n', 1);
    expect(held(move(Y.encodeStateAsUpdate(doc), 'abc'))).toEqual({
      [TO]: [{ name: 'A' }],
    });
  });

  it.each([`${V1_ROOT}/future`, 't/T/future'])(
    'refuses the unknown v2 type %s',
    (name) => {
      const doc = v2Doc(V1_ROOT, true);
      doc.getMap(name).set('k', 1);
      expect(moveDsheetToRoot(Y.encodeStateAsUpdate(doc), V1_ROOT, TO)).toEqual(
        { ok: false, reason: 'unsupported-format' },
      );
    },
  );

  it('reports a v2 sheet it cannot read as invalid instead of throwing', () => {
    const doc = v2Doc(V1_ROOT, true);
    doc.getMap('t/T/merges').set('broken', null);
    doc.getMap('t/T/merges').set('other', null);
    expect(moveDsheetToRoot(Y.encodeStateAsUpdate(doc), V1_ROOT, TO)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('moves a root that looks like the tab prefix', () => {
    const out = move(Y.encodeStateAsUpdate(v2Doc('t', true)), 't');
    expect(Object.keys(held(out)).sort()).toEqual(
      Object.keys(held(move(filledV2()))).sort(),
    );
  });

  it('leaves its input alone', () => {
    const input = migrated();
    const copy = input.slice();
    move(input);
    expect(input).toEqual(copy);
  });
});
