import * as Y from 'yjs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createSheetStore, initSheet } from '../../sheet-store';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import type { DataBlock } from '../../sheet-binding/queries';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import { TAB, makeBoundPair } from '../../sheet-binding/testing/bound-engines';
import { createContentChangeNotifier } from '../utils/content-change';
import {
  bindingMountKey,
  loadSheetBinding,
  openedSheet,
  storeOptions,
  syncEditorDataBlocks,
  watchUserEdits,
} from './use-sheet-store';

beforeAll(loadEngineLocale);

const block = (row: number, readRow: number): DataBlock => ({
  formulaName: 'COINGECKO',
  formula: '=COINGECKO(A1)',
  row,
  column: 1,
  rowRefrenced: [readRow],
  columnRefrenced: [0],
});

describe("the editor's data-block sync", () => {
  it("keeps a collaborator's change made after the editor read the list, and stores the block the editor added", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.writeDataBlocks(TAB, { '2_1': block(2, 0) });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    // B's editor reads the list and renders with it.
    const read = b.binding.dataBlocks();
    // A collaborator changes the block before B's sync effect runs.
    a.binding.writeDataBlocks(TAB, { '2_1': block(2, 1) });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    // B's effect runs with the list of its render, plus a block B added.
    syncEditorDataBlocks(
      b.binding,
      { [TAB]: { ...read[TAB], '4_1': block(4, 3) } },
      read,
    );
    await b.binding.idle();
    sync();
    await a.binding.idle();
    for (const engine of [a, b])
      expect(engine.binding.dataBlocks()).toEqual({
        [TAB]: { '2_1': block(2, 1), '4_1': block(4, 3) },
      });
  });

  it('stores a change the editor made to a block it read', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.writeDataBlocks(TAB, { '2_1': block(2, 0) });
    await a.binding.idle();
    const read = a.binding.dataBlocks();
    syncEditorDataBlocks(a.binding, { [TAB]: { '2_1': block(2, 3) } }, read);
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(b.binding.dataBlocks()).toEqual({ [TAB]: { '2_1': block(2, 3) } });
  });
});

describe('the host hears of edits made in store mode', () => {
  it("a recorded edit fires onContentChange once; a collaborator's batch fires nothing", async () => {
    const { a, b, sync } = await makeBoundPair();
    const onContentChange = vi.fn();
    const notifier = createContentChangeNotifier(
      () => ({ hasContent: true, userEdited: true, fingerprint: null }),
      () => onContentChange,
    );
    const notify = vi.fn(() => notifier.notify());
    watchUserEdits(a.store, notify);
    a.edit((d) => updateCell(d, 0, 0, null, '=1+1'));
    await a.binding.idle();
    notifier.flush();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(onContentChange).toHaveBeenCalledTimes(1);
    expect(onContentChange.mock.calls[0]).toEqual([
      { hasContent: true, userEdited: true, fingerprint: null },
    ]);

    b.edit((d) => updateCell(d, 1, 0, null, 'theirs'));
    await b.binding.idle();
    sync();
    await a.binding.idle();
    notifier.flush();
    expect(a.ctx.luckysheetfile[0].data?.[1]?.[0]?.v).toBe('theirs');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(onContentChange).toHaveBeenCalledTimes(1);
  });

  it('an undo, a redo, a data block and a comment anchor written here each notify', async () => {
    const { a } = await makeBoundPair();
    const notify = vi.fn();
    const stop = watchUserEdits(a.store, notify);
    a.edit((d) => updateCell(d, 0, 0, null, 'x'));
    await a.binding.idle();
    a.binding.undo();
    await a.binding.idle();
    a.binding.redo();
    await a.binding.idle();
    a.binding.writeDataBlocks(TAB, {
      '0_1': { row: 0, column: 1, rowRefrenced: [0], columnRefrenced: [0] },
    });
    a.binding.anchorComments([{ aliases: ['thread-1'], key: `${TAB}_0_0` }]);
    await a.binding.idle();
    expect(notify).toHaveBeenCalledTimes(5);
    stop();
    a.edit((d) => updateCell(d, 2, 0, null, 'y'));
    await a.binding.idle();
    expect(notify).toHaveBeenCalledTimes(5);
  });
});

describe("the Workbook's key in store mode", () => {
  it('names the binding: a new binding mounts a new Workbook, the same one keeps it', async () => {
    const { a, b } = await makeBoundPair();
    expect(bindingMountKey(null)).toBe('');
    expect(bindingMountKey(undefined)).toBe('');
    const first = bindingMountKey(a.binding);
    expect(first).not.toBe('');
    // Every render of the same binding gives the same key: one Workbook, one apply.
    expect(bindingMountKey(a.binding)).toBe(first);
    const second = bindingMountKey(b.binding);
    expect(second).not.toBe('');
    expect(second).not.toBe(first);
    expect(bindingMountKey(a.binding)).toBe(first);
  });
});

describe('a v2 sheet that fails to load', () => {
  const handlers = (live = true) => ({
    onLoaded: vi.fn(),
    onEvent: vi.fn(),
    isLive: () => live,
  });

  it('reports a load-failed event with the error name only, and shows no sheet', async () => {
    const { a } = await makeBoundPair();
    vi.spyOn(a.store, 'open').mockRejectedValue(
      new TypeError('cell A1 held the secret 4111'),
    );
    const h = handlers();
    await loadSheetBinding(a.binding, h);
    expect(h.onLoaded).not.toHaveBeenCalled();
    expect(h.onEvent).toHaveBeenCalledTimes(1);
    expect(h.onEvent).toHaveBeenCalledWith({
      type: 'load-failed',
      error: 'TypeError',
    });
    expect(JSON.stringify(h.onEvent.mock.calls)).not.toContain('secret');
  });

  it('reports a failure while reading a tab, not only while opening', async () => {
    const { a } = await makeBoundPair();
    vi.spyOn(a.store, 'readTab').mockRejectedValue(new RangeError('boom'));
    const h = handlers();
    await loadSheetBinding(a.binding, h);
    expect(h.onLoaded).not.toHaveBeenCalled();
    expect(h.onEvent).toHaveBeenCalledWith({
      type: 'load-failed',
      error: 'RangeError',
    });
  });

  it('hands the sheets over and reports nothing when the load works', async () => {
    const { a } = await makeBoundPair();
    const h = handlers();
    await loadSheetBinding(a.binding, h);
    expect(h.onEvent).not.toHaveBeenCalled();
    expect(h.onLoaded).toHaveBeenCalledTimes(1);
    expect(h.onLoaded.mock.calls[0][0].length).toBeGreaterThan(0);
  });

  it('says nothing once the hook has been torn down, for a failure or a success', async () => {
    const { a } = await makeBoundPair();
    const gone = handlers(false);
    await loadSheetBinding(a.binding, gone);
    expect(gone.onLoaded).not.toHaveBeenCalled();
    vi.spyOn(a.store, 'open').mockRejectedValue(new Error('boom'));
    await loadSheetBinding(a.binding, gone);
    expect(gone.onEvent).not.toHaveBeenCalled();
  });

  it('survives a host handler that throws: no unhandled rejection', async () => {
    const { a } = await makeBoundPair();
    vi.spyOn(a.store, 'open').mockRejectedValue(new Error('boom'));
    const h = handlers();
    h.onEvent.mockImplementation(() => {
      throw new Error('host bug');
    });
    await expect(loadSheetBinding(a.binding, h)).resolves.toBeUndefined();
    expect(h.onEvent).toHaveBeenCalledTimes(1);
  });
});

describe('a store kept open across a bootstrap that runs again', () => {
  const doc = new Y.Doc();

  it('stays open while the same doc and sheet are not ready', () => {
    const first = openedSheet(null, true, doc, 'a');
    expect(first).toEqual({ ydoc: doc, dsheetId: 'a' });
    expect(openedSheet(first, false, doc, 'a')).toBe(first);
    expect(openedSheet(first, true, doc, 'a')).toBe(first);
  });

  it('does not open before the first ready, or carry to another doc or sheet', () => {
    expect(openedSheet(null, false, doc, 'a')).toBeNull();
    const first = openedSheet(null, true, doc, 'a');
    expect(openedSheet(first, false, doc, 'b')).toBeNull();
    expect(openedSheet(first, false, new Y.Doc(), 'a')).toBeNull();
    expect(openedSheet(first, false, null, 'a')).toBeNull();
  });
});

describe('a store whose editor turns read-only and back', () => {
  it('refuses and takes writes as the flag says, without being rebuilt', async () => {
    const doc = new Y.Doc();
    initSheet(doc, 'sheet1', [{ id: 's1', rows: ['r0'], cols: ['c0'] }]);
    let readOnly = true;
    const store = createSheetStore(
      doc,
      'sheet1',
      storeOptions(
        () => readOnly,
        () => '',
      ),
    );
    const rename = () =>
      store.apply([{ op: 'setTabProps', tab: 's1', props: { name: 'New' } }]);
    const name = async () => (await store.open()).tabs[0].props.name;

    rename();
    expect(await name()).not.toBe('New');
    readOnly = false;
    rename();
    expect(await name()).toBe('New');
  });
});
