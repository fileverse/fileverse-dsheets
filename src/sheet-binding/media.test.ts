import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  insertImage,
  removeActiveImage,
  saveImage,
} from '../sheet-engine/core/modules/image';
import { insertIframe } from '../sheet-engine/core/modules/iframe';
import { copySheet } from '../sheet-engine/core/api/sheet';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore, type TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  ROOT,
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
  type BoundEngine,
} from './testing/bound-engines';

const g = globalThis as { window?: unknown };
const hadWindow = 'window' in g;

beforeAll(() => {
  loadEngineLocale();
  if (!hadWindow) g.window = { navigator: { userAgent: 'test agent' } };
});

afterAll(() => {
  if (!hadWindow) delete g.window;
});

const sheetOf = (engine: BoundEngine, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!;

const select = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
};

/** The toolbar's image insert, of a picture 200 x 100, at the selected cell. */
const addImage = (src: string) => (d: Context) => {
  select(0, 0)(d);
  insertImage(d, { src, width: 200, height: 100 } as HTMLImageElement);
};

/** The end of an image drag or resize: the image's new box, saved to the sheet. */
const moveImage =
  (id: string, box: { left: number; top: number; width?: number }) =>
  (d: Context) => {
    d.insertedImgs = (d.insertedImgs ?? []).map((img) =>
      img.id === id ? { ...img, ...box } : img,
    );
    saveImage(d);
  };

const removeImage = (id: string) => (d: Context) => {
  d.activeImg = id;
  removeActiveImage(d);
};

/** The frame box's delete button. */
const removeFrame = (id: string) => (d: Context) => {
  const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
  sheet.iframes = sheet.iframes?.filter((frame) => frame.id !== id);
};

const imagesOf = (engine: BoundEngine, tab = TAB) =>
  (sheetOf(engine, tab).images ?? []).map((img) => ({
    src: img.src,
    left: img.left,
    top: img.top,
    width: img.width,
  }));

const framesOf = (engine: BoundEngine, tab = TAB) =>
  (sheetOf(engine, tab).iframes ?? []).map((frame) => frame.src);

async function storedEntries(engine: BoundEngine, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return Object.values(
    chunks.find((chunk) => chunk.first)!.entries ?? {},
  ) as Array<Record<string, unknown>>;
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('images and frames', () => {
  it('an image inserted here shows on the other engine, drawn on its shown tab, and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    sync();
    await b.binding.idle();
    const expected = [
      { src: 'https://img.example/a.png', left: 0, top: 0, width: 100 },
    ];
    expect(imagesOf(a)).toEqual(expected);
    expect(imagesOf(b)).toEqual(expected);
    expect(b.ctx.insertedImgs?.map((img) => img.src)).toEqual([
      'https://img.example/a.png',
    ]);
    expect(sheetOf(b).images![0].id).toBe(sheetOf(a).images![0].id);
    const stored = await storedEntries(a);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ kind: 'image' });
    expect(imagesOf(await reopened(a))).toEqual(expected);
    expect(sheetOf(await reopened(a)).images![0]).not.toHaveProperty('kind');
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a moved and resized image keeps its entry, and a removed one goes from both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    const id = sheetOf(a).images![0].id;
    a.edit(moveImage(id, { left: 150, top: 40, width: 80 }));
    sync();
    await b.binding.idle();
    expect(imagesOf(b)).toEqual([
      { src: 'https://img.example/a.png', left: 150, top: 40, width: 80 },
    ]);
    expect(await storedEntries(a)).toHaveLength(1);
    a.edit(removeImage(id));
    sync();
    await b.binding.idle();
    expect(imagesOf(a)).toEqual([]);
    expect(imagesOf(b)).toEqual([]);
    expect(b.ctx.insertedImgs ?? []).toEqual([]);
    expect(await storedEntries(a)).toEqual([]);
  });

  it('images two collaborators insert at once both stay, in the same order on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    b.edit(addImage('https://img.example/b.png'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    expect(imagesOf(a)).toHaveLength(2);
    expect(imagesOf(b)).toEqual(imagesOf(a));
  });

  it('moving the upper of two images keeps it drawn on top, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    a.edit(addImage('https://img.example/b.png'));
    a.edit(moveImage(sheetOf(a).images![1].id, { left: 200, top: 200 }));
    sync();
    await b.binding.idle();
    const srcs = (engine: BoundEngine) =>
      imagesOf(engine).map((img) => img.src);
    expect(srcs(a)).toEqual([
      'https://img.example/a.png',
      'https://img.example/b.png',
    ]);
    expect(srcs(b)).toEqual(srcs(a));
  });

  it('undo removes an inserted image on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    sync();
    await b.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(imagesOf(a)).toEqual([]);
    expect(imagesOf(b)).toEqual([]);
  });

  it('a frame inserted here shows on the other engine, and its delete removes it from both', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => {
      select(1, 1)(d);
      insertIframe(d, 'https://dune.com/embeds/1/2');
    });
    sync();
    await b.binding.idle();
    expect(framesOf(b)).toEqual(['https://dune.com/embeds/1/2']);
    expect(b.ctx.insertedIframes?.map((frame) => frame.src)).toEqual([
      'https://dune.com/embeds/1/2',
    ]);
    expect(framesOf(await reopened(a))).toEqual([
      'https://dune.com/embeds/1/2',
    ]);
    a.edit(removeFrame(sheetOf(a).iframes![0].id));
    sync();
    await b.binding.idle();
    expect(framesOf(b)).toEqual([]);
    expect(await storedEntries(a)).toEqual([]);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it("a copied tab's image has an entry of its own: removing it from the copy leaves the source's", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(addImage('https://img.example/a.png'));
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    sync();
    await b.binding.idle();
    expect(imagesOf(b, copy)).toEqual(imagesOf(a, TAB));
    a.edit((d) => {
      d.insertedImgs = sheetOf(a, copy).images;
    });
    a.edit(removeImage(sheetOf(a, copy).images![0].id));
    sync();
    await b.binding.idle();
    expect(imagesOf(b, TAB)).toHaveLength(1);
    expect(imagesOf(b, copy)).toEqual([]);
    expect(await storedEntries(a, copy)).toEqual([]);
    expect(await storedEntries(a, TAB)).toHaveLength(1);
  });

  it("images in the migration's shape load, and moving one keeps its entry and the other entries", async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const seed = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    seed.apply([
      {
        op: 'setEntry',
        tab: TAB,
        type: 'entries',
        id: 'v1img0',
        value: {
          id: 'img_old_1',
          src: 'https://img.example/old.png',
          left: 10,
          top: 20,
          width: 30,
          height: 40,
          kind: 'image',
        },
      },
      ...[2, 10].map((n) => ({
        op: 'setEntry' as const,
        tab: TAB,
        type: 'entries' as const,
        id: `v1img${n}`,
        value: {
          id: `img_old_${n}`,
          src: `https://img.example/${n}.png`,
          left: 0,
          top: 0,
          width: 1,
          height: 1,
          kind: 'image',
        },
      })),
      {
        op: 'setEntry',
        tab: TAB,
        type: 'entries',
        id: 'v1alt0',
        value: { kind: 'alternateFormat', range: { kind: 'all' }, value: {} },
      },
    ]);
    const a = await bindEngine(doc);
    expect(imagesOf(a).map((img) => img.src)).toEqual([
      'https://img.example/old.png',
      'https://img.example/2.png',
      'https://img.example/10.png',
    ]);
    a.edit((d) => {
      d.insertedImgs = sheetOf(a).images;
    });
    a.edit(moveImage('img_old_1', { left: 50, top: 60 }));
    const chunks: TabChunk[] = [];
    await a.store.readTab(TAB, (chunk) => chunks.push(chunk));
    const entries = chunks.find((chunk) => chunk.first)!.entries ?? {};
    expect(Object.keys(entries).sort()).toEqual([
      'v1alt0',
      'v1img0',
      'v1img10',
      'v1img2',
    ]);
    expect(entries.v1img0).toMatchObject({ left: 50, top: 60, kind: 'image' });
    expect(a.events).toEqual([]);
  });
});
