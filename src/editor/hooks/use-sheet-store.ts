import { useEffect, useRef, useState } from 'react';
import isEqual from 'lodash/isEqual';
import type * as Y from 'yjs';
import {
  createSheetStore,
  type BatchOrigin,
  type SheetStore,
} from '../../sheet-store';
import {
  DEFAULT_SELF_CHECK_DELAY_MS,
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

/** The self-check's idle delay a host asked for, or the default for none or a value that is not a positive number. */
export function selfCheckDelayFor(ms: number | undefined): number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
    ? ms
    : DEFAULT_SELF_CHECK_DELAY_MS;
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
  selfCheckDelayMs,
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
  const callbacks = useRef({
    getFingerprint,
    onEvent,
    onUserEdit,
    selfCheckDelayMs,
  });
  callbacks.current = { getFingerprint, onEvent, onUserEdit, selfCheckDelayMs };

  useEffect(() => {
    if (!ready || !ydoc || format !== 2) return undefined;
    const store = createSheetStore(ydoc, dsheetId, {
      getFingerprint: () => callbacks.current.getFingerprint() ?? '',
      readOnly,
    });
    const binding = new SheetBinding(
      store,
      (event) => callbacks.current.onEvent?.(event),
      {
        selfCheckDelay: () =>
          selfCheckDelayFor(callbacks.current.selfCheckDelayMs),
      },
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
  }, [ready, ydoc, dsheetId, format, readOnly]);

  return state;
}
