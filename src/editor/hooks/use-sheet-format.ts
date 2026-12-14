import { useCallback, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import { readFormatVersion } from '../utils/format-gate';
import { subscribeSheetFormat } from '../utils/sheet-mode';

/**
 * The sheet's stored format, 1 without a doc. It is read during render, so the
 * first render after a change already sees it: state set by an effect would
 * leave one render on the old mode.
 */
export function useSheetFormat(doc: Y.Doc | null, dsheetId: string): number {
  const subscribe = useCallback(
    (onChange: () => void) =>
      doc ? subscribeSheetFormat(doc, dsheetId, onChange) : () => {},
    [doc, dsheetId],
  );
  const read = () => (doc ? readFormatVersion(doc, dsheetId) : 1);
  return useSyncExternalStore(subscribe, read, read);
}
