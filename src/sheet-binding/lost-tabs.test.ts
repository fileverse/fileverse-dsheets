import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  newSheetDocs,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const send = (from: BoundEngine, to: BoundEngine) =>
  Y.applyUpdate(
    to.doc,
    Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)),
    'remote',
  );

const tabs = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.map((sheet) => sheet.id).sort();

describe('a tab that concurrent moves left out of the order', () => {
  it('shows again in every engine, with its cells, and takes edits', async () => {
    const docs = newSheetDocs(5, 3, 3);
    const peers = [
      await bindEngine(docs[0]),
      await bindEngine(docs[1]),
      await bindEngine(docs[2]),
    ];
    const [a, b, c] = peers;
    const settle = async () => {
      for (let round = 0; round < 3; round += 1) {
        sync(a.doc, b.doc);
        sync(b.doc, c.doc);
        sync(a.doc, c.doc);
        for (const peer of peers) await peer.binding.idle();
      }
    };
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Two',
        after: TAB,
        rows: ['x0', 'x1'],
        cols: ['y0', 'y1'],
      },
      {
        op: 'setCells',
        tab: 'U',
        cells: [{ row: 'x0', col: 'y0', content: { v: 'kept' } }],
      },
    ]);
    await settle();
    c.edit((d) => {
      d.currentSheetId = 'U';
    });
    await c.binding.idle();
    const move = (peer: BoundEngine, after: string | null) =>
      peer.store.apply([{ op: 'moveTab', tab: 'U', after }]);
    move(a, null);
    send(a, c);
    move(b, null);
    send(b, c);
    move(a, TAB);
    await settle();

    for (const peer of peers) {
      expect(tabs(peer)).toEqual(['U', TAB].sort());
      const sheet = peer.ctx.luckysheetfile.find((s) => s.id === 'U')!;
      expect(sheet.name).toBe('Two');
      expect(sheet.data?.[0]?.[0]?.v).toBe('kept');
    }
    a.edit((d) => {
      d.currentSheetId = 'U';
      updateCell(d, 1, 1, null, 'after');
    });
    await settle();
    expect(
      c.ctx.luckysheetfile.find((s) => s.id === 'U')!.data?.[1]?.[1]?.v,
    ).toBe('after');
  });
});
