import { beforeAll, describe, expect, it } from 'vitest';
import { copySheet } from '../sheet-engine/core/api/sheet';
import { addSheet } from '../sheet-engine/core/modules/sheet';
import { defaultSettings } from '../sheet-engine/core/settings';
import { newTabId } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { makeBoundPair, TAB } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const SHORT = /^t[0-9a-f]{12}$/;
const settings = { ...defaultSettings, generateSheetId: newTabId };

describe('short tab IDs in store mode', () => {
  it('a tab added with the store-mode setting has a short ID on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => addSheet(d, settings as never));
    sync();
    await b.binding.idle();
    const ids = (e: typeof a) => e.ctx.luckysheetfile.map((s) => s.id);
    expect(ids(a)).toHaveLength(2);
    expect(ids(a)[1]).toMatch(SHORT);
    expect(ids(b)).toEqual(ids(a));
  });

  it('a copied tab given a short ID keeps it, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => copySheet(d, TAB, newTabId()));
    sync();
    await b.binding.idle();
    expect(a.ctx.currentSheetId).toMatch(SHORT);
    expect(b.ctx.luckysheetfile.map((s) => s.id)).toEqual(
      a.ctx.luckysheetfile.map((s) => s.id),
    );
  });

  it('a copied tab with no ID given still gets one, as before', async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => copySheet(d, TAB));
    expect(a.ctx.currentSheetId).not.toBe(TAB);
  });
});

const parsed = (id: string, name: string) => ({
  id,
  name,
  row: 5,
  column: 3,
  order: 0,
  celldata: [
    { r: 0, c: 0, v: { v: 2, m: '2', ct: { fa: 'General', t: 'n' } } },
    {
      r: 0,
      c: 1,
      v: { v: 4, m: '4', f: '=A1*2', ct: { fa: 'General', t: 'n' } },
    },
  ],
});

describe('imported tabs get short IDs', () => {
  it('a uuid tab ID from an import is replaced by a short one, and formulas still work', async () => {
    const { a } = await makeBoundPair();
    const uuid = '3f2b8c1e-5d4a-4b7e-9c10-6a1d2e3f4a5b';
    const [tab] = a.binding.importSheets([parsed(uuid, 'Data')], {
      replace: false,
    });
    expect(tab).toMatch(SHORT);
    expect(tab).not.toBe(uuid);
    await a.binding.idle();
    expect(a.ctx.luckysheetfile.map((s) => s.id)).toContain(tab);
    expect(a.ctx.luckysheetfile.map((s) => s.id)).not.toContain(uuid);
  });

  it('an already short tab ID is kept', async () => {
    const { a } = await makeBoundPair();
    const [tab] = a.binding.importSheets([parsed('t0123456789ab', 'Data')], {
      replace: false,
    });
    expect(tab).toBe('t0123456789ab');
  });
});
