import { describe, expect, it, vi } from 'vitest';

const MARKER = {
  height: null,
  isShow: false,
  left: null,
  top: null,
  value: '',
  width: null,
};

// shared-constants pulls in @fileverse/ui, which vitest cannot transform.
vi.mock('../constants/shared-constants', () => ({
  CELL_COMMENT_DEFAULT_VALUE: {
    height: null,
    isShow: false,
    left: null,
    top: null,
    value: '',
    width: null,
  },
}));
import {
  placeStoreThreads,
  setCommentMarkers,
  threadRefs,
} from './store-comments';

const sheets = () => [
  {
    id: 's1',
    data: [
      [{ v: 1, m: '1' }, null, { v: 2, m: '2', ps: { ...MARKER } }],
      [null, { ps: { ...MARKER } }, { v: 3, m: '3' }],
    ],
  },
  { id: 's2', data: [[null, { v: 'x', m: 'x' }]] },
];

describe('comments in store mode', () => {
  it('markers go on the cells that have a thread and come off the rest; other cells keep their objects', () => {
    const list = sheets();
    const untouched = list[0].data[1][2];
    setCommentMarkers(
      list as never,
      { s1_0_0: {}, s2_0_0: {}, WITHOUT_CELL_c9: {}, s9_0_0: {} },
      true,
    );
    expect(list[0].data[0][0]).toEqual({ v: 1, m: '1', ps: MARKER });
    expect(list[0].data[0][2]).toEqual({ v: 2, m: '2' });
    expect(list[0].data[1][1]).toBeNull();
    expect(list[0].data[1][2]).toBe(untouched);
    expect(list[1].data[0][0]).toEqual({ ps: MARKER });
  });

  it('with comments not allowed, every marker comes off', () => {
    const list = sheets();
    setCommentMarkers(list as never, { s1_0_0: {} }, false);
    expect(list[0].data[0][0]).toEqual({ v: 1, m: '1' });
    expect(list[0].data[0][2]).toEqual({ v: 2, m: '2' });
  });

  it('threads are listed with their id and content hash and the key they were made on', () => {
    expect(
      threadRefs({
        s1_0_0: { id: 'c1', contentHash: 'h1', key: 's1_0_0' },
        s1_1_1: { id: 'c2', key: 's1_1_1' },
        WITHOUT_CELL_3: { id: 'c3', key: 'WITHOUT_CELL_3' },
        s1_2_2: { key: 's1_2_2' },
      }),
    ).toEqual([
      { aliases: ['c1', 'h1'], key: 's1_0_0' },
      { aliases: ['c2'], key: 's1_1_1' },
      { aliases: ['c3'], key: 'WITHOUT_CELL_3' },
    ]);
  });

  // `cellKey` as the binding answers it: tab s2 is second in the tab order.
  const cellKey = (key: string) =>
    ({ '1_0_1': 's2_0_1', s1_0_0: 's1_0_0', '0_0_0': 's1_0_0' })[key] ?? null;

  it('a thread with no anchor and an older key is listed on the cell that key names', () => {
    const placed = placeStoreThreads(
      { '1_0_1': { id: 'c1', key: '1_0_1' } },
      {},
      cellKey,
    );
    expect(placed).toEqual({ s2_0_1: { id: 'c1', key: 's2_0_1' } });
  });

  it("an anchored thread is listed where its anchor is, not on its key's cell", () => {
    expect(
      placeStoreThreads(
        { '0_0_0': { id: 'c1', key: '0_0_0' } },
        { c1: 's1_4_0' },
        cellKey,
      ),
    ).toEqual({ s1_4_0: { id: 'c1', key: 's1_4_0' } });
  });

  it("a current key keeps its cell over an older key's thread, whichever comes first", () => {
    const legacy = { id: 'old', key: '0_0_0' };
    const current = { id: 'new', key: 's1_0_0' };
    for (const data of [
      { '0_0_0': legacy, s1_0_0: current },
      { s1_0_0: current, '0_0_0': legacy },
    ])
      expect(placeStoreThreads(data, {}, cellKey)).toEqual({
        s1_0_0: current,
        '0_0_0': legacy,
      });
  });

  it('a detached thread and a key naming no cell stay as they are', () => {
    const data = {
      WITHOUT_CELL_c1: { id: 'c1', key: 'WITHOUT_CELL_c1' },
      nowhere: { id: 'c2', key: 'nowhere' },
    };
    expect(placeStoreThreads(data, {}, cellKey)).toEqual(data);
  });
});
