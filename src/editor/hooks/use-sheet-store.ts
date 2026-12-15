import { useEffect, useRef, useState } from 'react';
import isEqual from 'lodash/isEqual';
import type * as Y from 'yjs';
import {
  createSheetStore,
  type BatchOrigin,
  type SheetStore,
  type SheetStoreOptions,
} from '../../sheet-store';
import {
  SheetBinding,
  errorName,
  type SheetStoreEvent,
} from '../../sheet-binding/binding';
import type { DataBlock } from '../../sheet-binding/queries';
import type { Sheet } from '../../sheet-engine/core/types';

export type SheetStoreState = { binding: SheetBinding; sheets: Sheet[] };

export type DataBlockList = Record<string, Record<string, DataBlock>>;

const bindingGenerations = new WeakMap<SheetBinding, number>();
let lastGeneration = 0;

/**
 * The part of the Workbook's key that names its binding, empty without one.
 * A Workbook connects with one `apply` for its life and serves one binding,
 * so a new binding (the store rebuilt) mounts a new Workbook.
 */
export function bindingMountKey(
  binding: SheetBinding | null | undefined,
): string {
  if (!binding) return '';
  let generation = bindingGenerations.get(binding);
  if (generation === undefined) {
    lastGeneration += 1;
    generation = lastGeneration;
    bindingGenerations.set(binding, generation);
  }
  return `-store-${generation}`;
}

/** Store batches a user action on this client made: not a collaborator's, not a load or cleanup. */
const USER_BATCHES: ReadonlySet<BatchOrigin> = new Set([
  'local',
  'undo',
  'redo',
  'anchors',
  'entries',
]);

/** Calls `notify` for each store batch a user action here made; returns a function that stops. */
export function watchUserEdits(
  store: SheetStore,
  notify: () => void,
): () => void {
  return store.onChange((batch) => {
    if (USER_BATCHES.has(batch.origin)) notify();
  });
}

/**
 * Stores the data blocks the editor changed since `read`, the list it last
 * read from the store: a block a collaborator changed after that read keeps
 * the collaborator's value.
 */
export function syncEditorDataBlocks(
  binding: SheetBinding,
  list: DataBlockList,
  read: DataBlockList | null,
): void {
  const edited: DataBlockList = {};
  for (const [tab, blocks] of Object.entries(list)) {
    const changed = Object.entries(blocks).filter(
      ([key, block]) => !isEqual(read?.[tab]?.[key], block),
    );
    if (changed.length > 0) edited[tab] = Object.fromEntries(changed);
  }
  binding.syncDataBlocks(edited);
}

/**
 * Loads the binding's sheets. A failed load is reported as a `load-failed`
 * event (the error's name only) instead of leaving the editor on an empty
 * area with no event; nothing is said once the hook has been torn down.
 */
export async function loadSheetBinding(
  binding: Pick<SheetBinding, 'load'>,
  handlers: {
    onLoaded: (sheets: Sheet[]) => void;
    onEvent: (event: SheetStoreEvent) => void;
    isLive: () => boolean;
  },
): Promise<void> {
  try {
    const sheets = await binding.load();
    if (handlers.isLive()) handlers.onLoaded(sheets);
  } catch (error) {
    if (!handlers.isLive()) return;
    try {
      handlers.onEvent({ type: 'load-failed', error: errorName(error) });
    } catch {
      // The host's own error; there is nothing more to report it through.
    }
  }
}

/** The doc and sheet a store was first ready for. */
export type OpenedSheet = { ydoc: Y.Doc; dsheetId: string };

/**
 * Which sheet the store stays open for. The bootstrap runs again over the same
 * doc (a local store refresh, a read-only change) and is not ready meanwhile;
 * rebuilding the store then would mount a new Workbook, losing the selection
 * and any open editor. What the new run reads reaches the store as updates.
 */
export function openedSheet(
  previous: OpenedSheet | null,
  ready: boolean,
  ydoc: Y.Doc | null,
  dsheetId: string,
): OpenedSheet | null {
  const same = previous?.ydoc === ydoc && previous?.dsheetId === dsheetId;
  if (same) return previous;
  return ready && ydoc ? { ydoc, dsheetId } : null;
}

/** Store options whose read-only flag is read on every write. */
export function storeOptions(
  readOnly: () => boolean,
  getFingerprint: () => string,
): SheetStoreOptions {
  return {
    getFingerprint,
    get readOnly() {
      return readOnly();
    },
  };
}

/**
 * Opens the sheet store once the doc is bootstrapped and holds a v2 sheet, and
 * builds the engine sheets from it.
 */
export function useSheetStore({
  format,
  ready,
  ydoc,
  dsheetId,
  readOnly,
  getFingerprint,
  onEvent,
  onUserEdit,
}: {
  /** The sheet's stored format. */
  format: number;
  ready: boolean;
  ydoc: Y.Doc | null;
  dsheetId: string;
  readOnly: boolean;
  getFingerprint: () => string | null;
  onEvent?: (event: SheetStoreEvent) => void;
  /** Called after each store change a user action here made, so the host hears of it. */
  onUserEdit?: () => void;
  selfCheckDelayMs?: number;
}): SheetStoreState | null {
  const [state, setState] = useState<SheetStoreState | null>(null);
  const callbacks = useRef({ getFingerprint, onEvent, onUserEdit });
  callbacks.current = { getFingerprint, onEvent, onUserEdit };
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const openedRef = useRef<OpenedSheet | null>(null);
  openedRef.current = openedSheet(openedRef.current, ready, ydoc, dsheetId);
  const opened = openedRef.current;

  useEffect(() => {
    if (!opened || format !== 2) return undefined;
    const store = createSheetStore(
      opened.ydoc,
      opened.dsheetId,
      storeOptions(
        () => readOnlyRef.current,
        () => callbacks.current.getFingerprint() ?? '',
      ),
    );
    const binding = new SheetBinding(store, (event) =>
      callbacks.current.onEvent?.(event),
    );
    const stopEdits = watchUserEdits(store, () =>
      callbacks.current.onUserEdit?.(),
    );
    let live = true;
    void loadSheetBinding(binding, {
      onLoaded: (sheets) => setState({ binding, sheets }),
      onEvent: (event) => callbacks.current.onEvent?.(event),
      isLive: () => live,
    });
    return () => {
      live = false;
      stopEdits();
      binding.destroy();
      store.destroy();
      setState(null);
    };
  }, [opened, format]);

  return state;
}
