import type * as Y from 'yjs';
import { STORE_FORMAT } from '../sheet-store/layout';
import { readStoreFormat } from '../sheet-store/store';
import { decodeDsheet, isComplete, type DsheetContent } from './decode';
import { computeHasContent } from './has-content';
import { listRoots } from './roots';

export type DsheetRootInfo = {
  root: string;
  /** 1, 2, or higher than this package knows. */
  format: number;
  /** Null when the format is unknown to this package. */
  hasContent: boolean | null;
};

export type DsheetInspection =
  /**
   * Not base64, not a Yjs update, an update that misses its base, or a layout
   * that cannot be told apart.
   */
  | { status: 'invalid' }
  /** A Yjs update with no sheet in it. */
  | { status: 'empty' }
  | { status: 'ok'; roots: DsheetRootInfo[] };

/** The sheets in `doc`, as `listRoots` finds them, each with its format and whether it holds content. */
export function findRoots(doc: Y.Doc): DsheetRootInfo[] | null {
  return (
    listRoots(doc)?.map((root) => {
      const format = readStoreFormat(doc, root);
      return {
        root,
        format,
        hasContent: format > STORE_FORMAT ? null : computeHasContent(doc, root),
      };
    }) ?? null
  );
}

export function inspectDsheetContent(content: DsheetContent): DsheetInspection {
  const doc = decodeDsheet(content);
  if (!doc) return { status: 'invalid' };
  try {
    const roots = isComplete(doc) ? findRoots(doc) : null;
    if (!roots) return { status: 'invalid' };
    return roots.length === 0 ? { status: 'empty' } : { status: 'ok', roots };
  } finally {
    doc.destroy();
  }
}
