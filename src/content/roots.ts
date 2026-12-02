import type * as Y from 'yjs';
import { TAB_ARRAYS, TAB_MAPS } from '../sheet-store/layout';
import { readStoreFormat } from '../sheet-store/store';
import { hasListContent, isMapShaped } from './shape';

const META_SUFFIX = '/meta';

const TAB_TYPE_NAMES: ReadonlySet<string> = new Set([
  ...TAB_MAPS,
  ...TAB_ARRAYS,
]);

const isTabType = (name: string) => {
  const tab = /^t\/[^/]+\/([^/]+)$/.exec(name);
  return !!tab && TAB_TYPE_NAMES.has(tab[1]);
};

/**
 * The roots of the sheets in `doc`, sorted, or null when the layout is
 * ambiguous: two v2 sheets, or per-tab types with no v2 sheet to own them.
 * Whether a sheet holds anything is not looked at.
 */
export function listRoots(doc: Y.Doc): string[] | null {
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
    if (owned(name) || !hasListContent(type)) return false;
    return doc.getArray(name).length > 0;
  });

  return [...later, ...v1].sort();
}
