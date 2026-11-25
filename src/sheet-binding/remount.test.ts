import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const shown = (engine: BoundEngine, r: number, c: number, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)?.data?.[r]?.[c]?.v ??
  null;

const tabs = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.map((s) => s.id);

describe('the Workbook mounting again over a binding that kept running', () => {
  it('shows every change made since the sheets were first loaded, and keeps sending edits', async () => {
    const { a, b, toA, toB } = await makeRelayedPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 'gone' } as never));
    toB.all();
    await b.binding.idle();
    const withGone = b.ctx;
    a.edit(set(0, 0, 'before the insert'));
    a.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => deleteSheet(d, 'gone'));
    toB.all();
    await b.binding.idle();
    b.remount();
    await b.binding.idle();
    expect(tabs(b)).toEqual(tabs(a));
    b.remount(withGone);
    await b.binding.idle();
    expect(tabs(b)).toEqual(tabs(a));
    expect(b.ctx.luckysheetfile[0].rowIds).toEqual(
      a.ctx.luckysheetfile[0].rowIds,
    );
    expect(shown(b, 1, 0)).toBe('before the insert');
    expect(await b.binding.selfCheck()).toBe(0);
    b.edit(set(2, 2, 'after the remount'));
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(shown(a, 2, 2)).toBe('after the remount');
  });

  it('changes that arrive while it is unmounted are drawn from the store, not applied to the old sheets first', async () => {
    const { a, b, toA, toB } = await makeRelayedPair();
    a.edit(set(0, 0, '2'));
    a.edit(set(0, 1, '=A1*3'));
    toB.all();
    await b.binding.idle();
    b.unmount();
    a.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    a.edit(set(1, 0, '5'));
    toB.all();
    b.remount();
    await b.binding.idle();
    b.binding.flushRepairs();
    await b.binding.idle();
    expect(b.events.filter((e) => e.type === 'apply-failed')).toEqual([]);
    expect(shown(b, 1, 1)).toBe(15);
    expect(await b.binding.selfCheck()).toBe(0);
    toA.all();
    await a.binding.idle();
    expect(shown(a, 1, 1)).toBe(15);
  });

  it('no result computed on the old sheets reaches the store', async () => {
    const { a, b, toA, toB } = await makeRelayedPair();
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1+B1'));
    toB.all();
    await b.binding.idle();
    const loadedHere = b.ctx;
    a.edit(set(0, 1, '10'));
    toB.all();
    await b.binding.idle();
    b.unmount();
    a.edit(set(0, 0, '2'));
    await a.binding.idle();
    toB.all();
    b.remount(loadedHere);
    await b.binding.idle();
    b.binding.flushRepairs();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(shown(b, 0, 2)).toBe(12);
    expect(shown(a, 0, 2)).toBe(12);
  });

  it('an edit the old Workbook reserved but never ran does not hold back later edits', async () => {
    const { a, b, toA } = await makeRelayedPair();
    b.binding.reserve();
    b.unmount();
    b.remount();
    await b.binding.idle();
    b.edit(set(2, 2, 'after the remount'));
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(shown(a, 2, 2)).toBe('after the remount');
    expect(await b.binding.selfCheck()).toBe(0);
  });

  it('an edit the new Workbook reserved before it connected is sent', async () => {
    const { a, b, toA } = await makeRelayedPair();
    b.binding.reserve();
    b.unmount();
    const send = b.hold(set(2, 2, 'reserved before the connect'));
    b.remount(b.ctx);
    send();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(shown(a, 2, 2)).toBe('reserved before the connect');
    expect(shown(b, 2, 2)).toBe('reserved before the connect');
    expect(await b.binding.selfCheck()).toBe(0);
  });
});
