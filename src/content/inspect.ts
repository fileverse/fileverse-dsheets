import type * as Y from 'yjs';
import { TAB_ARRAYS, TAB_MAPS, STORE_FORMAT } from '../sheet-store/layout';
import { readStoreFormat } from '../sheet-store/store';
import { decodeDsheet, isComplete, type DsheetContent } from './decode';
import { computeHasContent } from './has-content';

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

const META_SUFFIX = '/meta';

const TAB_TYPE_NAMES: ReadonlySet<string> = new Set([
  ...TAB_MAPS,
  ...TAB_ARRAYS,
]);

const isTabType = (name: string) => {
  const tab = /^t\/[^/]+\/([^/]+)$/.exec(name);
  return !!tab && TAB_TYPE_NAMES.has(tab[1]);
};

// A decoded type is untyped until read, and getArray types it for good, so the
// shape is checked before any read.
type RawType = { _map: Map<string, unknown>; _start: unknown };
const raw = (type: unknown) => type as RawType;
const isMapShaped = (type: unknown) =>
  raw(type)._map.size > 0 && raw(type)._start === null;

/**
 * The sheets in `doc`, sorted by root, or null when the layout is ambiguous:
 * two v2 sheets, or per-tab types with no v2 sheet to own them.
 */
export function findRoots(doc: Y.Doc): DsheetRootInfo[] | null {
  const names = [...doc.share.keys()];
  const later = names
    .filter(
      (name) => name.endsWith(META_SUFFIX) && isMapShaped(doc.share.get(name)),
    )
    .map((name) => name.slice(0, -META_SUFFIX.length))
    .filter((root) => readStoreFormat(doc, root) > 1);
  const hasTabTypes = names.some(isTabType);
  if (later.length > 1 || (later.length === 0 && hasTabTypes)) return null;

  const owned = (name: string) =>
    isTabType(name) ||
    later.some(
      (root) =>
        name === root ||
        name.startsWith(`${root}:`) ||
        name.startsWith(`${root}/`),
    );
  const v1 = names.filter((name) => {
    const type = doc.share.get(name);
    if (owned(name) || raw(type)._start === null) return false;
    return doc.getArray(name).length > 0;
  });

  return [...later, ...v1].sort().map((root) => {
    const format = readStoreFormat(doc, root);
    return {
      root,
      format,
      hasContent: format > STORE_FORMAT ? null : computeHasContent(doc, root),
    };
  });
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
