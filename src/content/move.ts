import { fromUint8Array } from 'js-base64';
import * as Y from 'yjs';
import {
  parseTypeName,
  STORE_FORMAT,
  TAB_ARRAYS,
  WORKBOOK_ARRAYS,
  WORKBOOK_MAPS,
} from '../sheet-store/layout';
import { readStoreFormat, settleOrders } from '../sheet-store/store';
import { v1CommentAnchorsName } from '../sheet-store/v1/read-v1';
import { decodeDsheet, isComplete, type DsheetContent } from './decode';
import { findRoots } from './inspect';
import { isMapShaped } from './shape';

export type DsheetMove =
  | { ok: true; content: string }
  | {
      ok: false;
      reason: 'empty' | 'invalid' | 'no-such-root' | 'unsupported-format';
    };

/** Comment anchors belong to the comments of the source file. */
const ANCHORS = 'commentAnchors';
/** Meta keys and the record the v1 inbox keeps; both describe source history. */
const MIGRATION_META = 'v1';
const INBOX_RECORD = 'v1Handled';

const ARRAYS: ReadonlySet<string> = new Set([
  ...WORKBOOK_ARRAYS,
  ...TAB_ARRAYS,
]);

const copyValue = (value: unknown) =>
  value instanceof Y.AbstractType ? value.clone() : value;

function copyArray(source: Y.Doc, from: string, target: Y.Doc, to: string) {
  const items = source.getArray<unknown>(from).toArray();
  target.getArray<unknown>(to).push(items.map(copyValue));
}

function copyMap(
  source: Y.Doc,
  from: string,
  target: Y.Doc,
  to: string,
  skip: (key: string) => boolean = () => false,
) {
  const out = target.getMap<unknown>(to);
  source.getMap<unknown>(from).forEach((value, key) => {
    if (!skip(key)) out.set(key, copyValue(value));
  });
}

/** The v1 array and its `from:` siblings, each copied by its stored shape. */
function moveV1(source: Y.Doc, from: string, target: Y.Doc, to: string) {
  copyArray(source, from, target, to);
  for (const name of [...source.share.keys()]) {
    if (!name.startsWith(`${from}:`) || name === v1CommentAnchorsName(from))
      continue;
    const renamed = `${to}${name.slice(from.length)}`;
    if (isMapShaped(source.share.get(name)))
      copyMap(source, name, target, renamed);
    else copyArray(source, name, target, renamed);
  }
}

/**
 * The store's types, by the layout's own lists. A migrated sheet's v1 array,
 * `from:` siblings and bookkeeping stay behind: under new clocks the inbox
 * would take the old v1 writes for new ones. False for a type under this
 * sheet that the layout does not list, which would otherwise be lost.
 */
function moveStore(
  source: Y.Doc,
  from: string,
  target: Y.Doc,
  to: string,
): boolean {
  for (const name of [...source.share.keys()]) {
    const parsed = parseTypeName(from, name);
    if (!parsed) {
      if (name.startsWith('t/')) return false;
      continue;
    }
    if (parsed.tab !== null) {
      if (ARRAYS.has(parsed.name)) copyArray(source, name, target, name);
      else copyMap(source, name, target, name);
      continue;
    }
    if (parsed.name === ANCHORS || parsed.name === INBOX_RECORD) continue;
    const renamed = `${to}/${parsed.name}`;
    if (ARRAYS.has(parsed.name)) copyArray(source, name, target, renamed);
    else if ((WORKBOOK_MAPS as readonly string[]).includes(parsed.name))
      copyMap(source, name, target, renamed, (key) =>
        parsed.name === 'meta' ? key.startsWith(MIGRATION_META) : false,
      );
    else return false;
  }
  return true;
}

/**
 * A copy of the sheet at `from`, stored under `to`, without its comment
 * anchors. Tab, row and column IDs are kept. The result has a Yjs history of
 * its own: use it only for a new file, never merge it back into the source.
 */
export function moveDsheetToRoot(
  content: DsheetContent,
  from: string,
  to: string,
): DsheetMove {
  const source = decodeDsheet(content);
  if (!source) return { ok: false, reason: 'invalid' };
  const target = new Y.Doc();
  try {
    const roots = isComplete(source) ? findRoots(source) : null;
    if (!roots) return { ok: false, reason: 'invalid' };
    if (roots.length === 0) return { ok: false, reason: 'empty' };
    if (!roots.some((info) => info.root === from))
      return { ok: false, reason: 'no-such-root' };
    const format = readStoreFormat(source, from);
    if (format > STORE_FORMAT)
      return { ok: false, reason: 'unsupported-format' };
    // On the private doc, while it still holds the migration records.
    if (format === STORE_FORMAT) settleOrders(source, from);
    let known = true;
    target.transact(() => {
      if (format === STORE_FORMAT) known = moveStore(source, from, target, to);
      else moveV1(source, from, target, to);
    });
    if (!known) return { ok: false, reason: 'unsupported-format' };
    return {
      ok: true,
      content: fromUint8Array(Y.encodeStateAsUpdate(target)),
    };
  } catch {
    // A sheet that cannot be read is never copied in part.
    return { ok: false, reason: 'invalid' };
  } finally {
    source.destroy();
    target.destroy();
  }
}
