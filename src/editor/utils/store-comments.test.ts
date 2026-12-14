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
import { setCommentMarkers, threadRefs } from './store-comments';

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
});
