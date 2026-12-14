import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import type { Command } from '../sheet-store';
import { loadEngineLocale, runRecipe } from './testing/engine-harness';
import {
  cellOf,
  gridOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const localUndo = (engine: BoundEngine) =>
  engine.batches.filter((b) => b.origin === 'local').at(-1)?.history.undo;

function sentCommands(engine: BoundEngine): Command[] {
  const sent: Command[] = [];
  const apply = engine.store.apply.bind(engine.store);
  engine.store.apply = (commands, meta) => {
    sent.push(...commands);
    return apply(commands, meta);
  };
  return sent;
}

/**
 * Runs the last recorded update again the way React does when it rebases
 * updates of different priority: from `base`, after the updates in `under`,
 * with the binding's later updates (`after`) run again on top.
 */
function rebase(
  engine: BoundEngine,
  base: Context,
  under: Array<(draft: Context) => void>,
  after: Array<(draft: Context) => void>,
) {
  const { updater } = engine.lastRecorded!;
  let ctx = base;
  for (const recipe of under) ctx = runRecipe(ctx, recipe).ctx;
  ctx = updater(ctx);
  for (const recipe of after) ctx = runRecipe(ctx, recipe).ctx;
  engine.ctx = ctx;
}

describe('a recorded edit that React runs again after it was sent', () => {
  it('keeps what was sent, value included, though the cell editor it read is empty now', async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    let typed = '=A1';
    const base = a.ctx;
    const from = a.applied.length;
    a.edit((d) => updateCell(d, 6, 0, null, typed));
    const echoes = a.applied.slice(from);
    const sent = sentCommands(a);
    typed = '';
    rebase(a, base, [], echoes);
    expect(cellOf(a, 6, 0)).toMatchObject({ f: '=A1', v: 1 });
    expect(sent).toEqual([]);
    expect(localUndo(a)).toBe(2);
    sync();
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it('sends the first run when React runs it twice before the commit', async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    let typed = '=A1';
    const base = a.ctx;
    const send = a.hold((d) => updateCell(d, 6, 0, null, typed));
    typed = '';
    a.ctx = a.lastRecorded!.updater(base);
    send();
    expect(cellOf(a, 6, 0)).toMatchObject({ f: '=A1', v: 1 });
    sync();
    expect(cellOf(b, 6, 0)).toMatchObject({ f: '=A1', v: 1 });
  });

  it('does not make a different edit on the second run', async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    let row = 6;
    const base = a.ctx;
    const from = a.applied.length;
    a.edit((d) => updateCell(d, row, 0, null, '=A1'));
    const echoes = a.applied.slice(from);
    row = 7;
    rebase(a, base, [], echoes);
    expect(cellOf(a, 6, 0)).toMatchObject({ f: '=A1', v: 1 });
    expect(cellOf(a, 7, 0)).toBeNull();
    sync();
    expect(gridOf(b)).toEqual(gridOf(a));
  });

  it("lands on its own row when a collaborator's insert is run under it", async () => {
    const { a, b, sync } = await makeBoundPair(12, 3);
    a.edit((d) => updateCell(d, 0, 0, null, '1'));
    sync();
    b.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 5,
        count: 1,
        direction: 'rightbottom',
        id: 's1',
      } as never),
    );
    const base = a.ctx;
    let from = a.applied.length;
    a.edit((d) => updateCell(d, 6, 0, null, '=A1'));
    const echoes = a.applied.slice(from);
    from = a.applied.length;
    sync();
    await a.binding.idle();
    const insert = a.applied.slice(from);
    rebase(a, base, insert, echoes);
    expect(cellOf(a, 7, 0)).toMatchObject({ f: '=A1', v: 1 });
    expect(cellOf(a, 6, 0)).toBeNull();
    await b.binding.idle();
    expect(gridOf(b)).toEqual(gridOf(a));
  });
});
