import omit from 'lodash/omit';
import type { Sheet } from '../../sheet-engine/core/types';
import type { CommentThreadRef } from '../../sheet-binding/comments';
import { CELL_COMMENT_DEFAULT_VALUE } from '../constants/shared-constants';
import {
  applyCommentAnchorMap,
  commentAliases,
  type CommentAnchorRecord,
} from './comment-anchors-ydoc';

/** Each thread with its aliases (id, content hash) and the cell key it was made on, for anchoring threads in the store. */
export function threadRefs(
  commentsData: Record<string, CommentAnchorRecord> | null | undefined,
): CommentThreadRef[] {
  const out: CommentThreadRef[] = [];
  for (const [key, comment] of Object.entries(commentsData ?? {})) {
    const aliases = commentAliases(comment);
    if (aliases.length > 0) out.push({ aliases, key: comment?.key ?? key });
  }
  return out;
}

/**
 * Each thread under the cell key it shows at: its anchor's, or, for one with no
 * anchor yet (as on a viewer, who writes none), the cell its own key names, so
 * that markers and popups find a thread with an older key. A key already in
 * the current form keeps its cell over an older one naming the same cell.
 */
export function placeStoreThreads<T extends CommentAnchorRecord>(
  commentsData: Record<string, T> | null | undefined,
  anchorKeys: Record<string, string>,
  cellKey: (key: string) => string | null,
): Record<string, T> {
  const entries = Object.entries(
    applyCommentAnchorMap(commentsData, anchorKeys),
  );
  const taken = new Set(
    entries.filter(([key]) => cellKey(key) === key).map(([key]) => key),
  );
  const out: Record<string, T> = {};
  for (const [key, comment] of entries) {
    const named = cellKey(key);
    if (named === null || named === key || taken.has(named)) out[key] = comment;
    else {
      taken.add(named);
      out[named] = { ...comment, key: named };
    }
  }
  return out;
}

/**
 * Puts the comment marker (`ps`) on every cell that has a thread, keyed
 * `<tab>_<row>_<col>`, and takes it off the rest. Only cells whose marker
 * changes are replaced; an empty cell gets a marker-only object, as v1 does.
 */
export function setCommentMarkers(
  sheets: Sheet[],
  anchored: Record<string, unknown>,
  allowComments: boolean,
): void {
  const wanted = new Set(allowComments ? Object.keys(anchored) : []);
  for (const sheet of sheets) {
    const data = sheet.data as Array<Array<Record<string, unknown> | null>>;
    if (!data) continue;
    data.forEach((row, r) =>
      row.forEach((cell, c) => {
        const want = wanted.has(`${sheet.id}_${r}_${c}`);
        if (want && !cell?.ps)
          row[c] = { ...cell, ps: { ...CELL_COMMENT_DEFAULT_VALUE } };
        else if (!want && cell?.ps) {
          const rest = omit(cell, 'ps');
          row[c] = Object.keys(rest).length > 0 ? rest : null;
        }
      }),
    );
  }
}
