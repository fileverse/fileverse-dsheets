import { beforeAll, describe, expect, it } from 'vitest';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { addSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import { CommentBook } from './comments';
import { PositionIndex } from './position-index';
import { loadEngineLocale } from './testing/engine-harness';
import { moveBlock } from './testing/move-block';
import { TAB, makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const insertAbove = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: d.currentSheetId,
    templateSourceRows: [index],
  });

describe('comment anchors: edges', () => {
  it("a thread's aliases converge to one row when clients anchor them concurrently", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(insertAbove(1));
    await a.binding.idle();
    const both = [{ aliases: ['c1', 'h1'], key: `${TAB}_2_0` }];
    a.binding.anchorComments(both);
    b.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_2_0` }]);
    sync();
    await a.binding.idle();
    await b.binding.idle();
    a.binding.anchorComments(both);
    b.binding.anchorComments(both);
    sync();
    await a.binding.idle();
    await b.binding.idle();
    for (const engine of [a, b]) {
      const keys = engine.binding.commentKeys();
      expect(keys.h1).toBe(keys.c1);
    }
    expect(a.binding.commentKeys()).toEqual(b.binding.commentKeys());
  });

  it('an alias added after its thread moved takes the moved anchor, and undoing the move takes both back', async () => {
    const { a } = await makeBoundPair();
    a.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_1_0` }]);
    a.edit(moveBlock({ row: [1, 1], column: [0, 0] }, [5, 3]));
    await a.binding.idle();
    a.binding.anchorComments([{ aliases: ['c1', 'h1'], key: `${TAB}_1_0` }]);
    await a.binding.idle();
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_5_3`,
      h1: `${TAB}_5_3`,
    });
    a.binding.undo();
    await a.binding.idle();
    a.binding.anchorComments([{ aliases: ['c1', 'h1'], key: `${TAB}_1_0` }]);
    await a.binding.idle();
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_1_0`,
      h1: `${TAB}_1_0`,
    });
  });

  it('a thread whose alias anchors differ is repaired to its first alias that has one', async () => {
    const { a } = await makeBoundPair();
    a.binding.anchorComments([{ aliases: ['h1'], key: `${TAB}_3_0` }]);
    a.binding.anchorComments([{ aliases: ['c1'], key: `${TAB}_1_0` }]);
    a.binding.anchorComments([{ aliases: ['c1', 'h1'], key: `${TAB}_9_0` }]);
    expect(a.binding.commentKeys()).toEqual({
      c1: `${TAB}_1_0`,
      h1: `${TAB}_1_0`,
    });
  });

  it('keys naming a tab by its position, or no tab, get their first anchor', () => {
    const sheet = (id: string): Sheet =>
      ({
        id,
        rowIds: ['r0', 'r1', 'r2'],
        colIds: ['c0', 'c1'],
      }) as unknown as Sheet;
    const index = PositionIndex.fromSheets([sheet('tA'), sheet('tB')]);
    const tabs = ['tA', 'tB'];
    const book = new CommentBook();
    book.load({});
    const first = (
      book.firstAnchors as (
        t: unknown,
        i: PositionIndex,
        tabs: string[],
      ) => Record<string, unknown>
    ).bind(book);
    expect(
      first(
        [
          { aliases: ['o'], key: '1_2_1' },
          { aliases: ['p'], key: '1_1' },
          { aliases: ['q'], key: 'tA_0_0' },
        ],
        index,
        tabs,
      ),
    ).toEqual({
      o: { tab: 'tB', row: 'r2', col: 'c1' },
      p: { tab: 'tA', row: 'r1', col: 'c1' },
      q: { tab: 'tA', row: 'r0', col: 'c0' },
    });
  });

  it("a collaborator's new tab and the thread anchored on it reach the listener", async () => {
    const { a, b, sync } = await makeBoundPair();
    const seen: Array<Record<string, string>> = [];
    b.binding.onAnchors(() => seen.push(b.binding.commentKeys()));
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    await a.binding.idle();
    a.binding.anchorComments([{ aliases: ['c1'], key: 't2_1_1' }]);
    sync();
    await b.binding.idle();
    expect(seen).toContainEqual({ c1: 't2_1_1' });
    expect(b.binding.commentKeys()).toEqual({ c1: 't2_1_1' });
  });

  it('keys naming a tab by position, or no tab, get their first anchor and show at the right cell on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    a.binding.anchorComments([
      { aliases: ['o'], key: '1_2_1' },
      { aliases: ['p'], key: '3_1' },
    ]);
    sync();
    await a.binding.idle();
    await b.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.commentKeys()).toEqual({
        o: 't2_2_1',
        p: `${TAB}_3_1`,
      });
  });
});
