import type * as Y from 'yjs';
import type {
  CommentAnchorMove,
  CommentAnchorRestore,
} from '../../sheet-engine/core/settings';
import {
  applyYdocCommentAnchors,
  commentAliases,
  CommentAnchorRecord,
  getCommentAnchorsYMap,
  writeCommentAnchorsToYdoc,
} from './comment-anchors-ydoc';
import { isFormatLocked } from './format-gate';
import {
  commentKeyMovesById,
  remapCommentAnchors,
} from './remap-comment-anchors';

type AliasChange = {
  alias: string;
  before: string | undefined;
  after: string;
};

type ThreadMove = { alias: string; before: string; after: string };

/**
 * Moves comment threads with a v1 structural edit. Undo and redo replay only
 * cell patches, so this also returns how to take the threads back and forth.
 */
export function applyCommentAnchorMove<T extends CommentAnchorRecord>({
  ydoc,
  dsheetId,
  commentsData,
  move,
  handleContentPortal,
  onCellPositionsChanged,
}: {
  ydoc: Y.Doc | null | undefined;
  dsheetId: string;
  commentsData: Record<string, T> | null | undefined;
  move: CommentAnchorMove;
  handleContentPortal?: () => void;
  onCellPositionsChanged?: (move: CommentAnchorMove) => void;
}): CommentAnchorRestore | undefined {
  const current = applyYdocCommentAnchors(commentsData ?? {}, ydoc, dsheetId);
  const remapped = remapCommentAnchors(current, move);
  const map =
    ydoc && dsheetId ? getCommentAnchorsYMap(ydoc, dsheetId) : undefined;
  const previous = new Map(map?.entries());
  writeCommentAnchorsToYdoc({
    ydoc,
    dsheetId,
    commentsData: remapped,
    keyMoves: commentKeyMovesById(current, remapped),
    handleContentPortal,
  });
  onCellPositionsChanged?.(move);
  if (!ydoc || !map) return undefined;

  // Where each thread was and now is, by each name it goes by.
  const threads: ThreadMove[] = [];
  const nextKeys = new Map<string, string>();
  for (const [key, comment] of Object.entries(remapped)) {
    for (const alias of commentAliases(comment)) nextKeys.set(alias, key);
  }
  for (const [key, comment] of Object.entries(current)) {
    for (const alias of commentAliases(comment)) {
      const after = nextKeys.get(alias);
      if (after && after !== key) threads.push({ alias, before: key, after });
    }
  }
  const startOf = new Map(
    Object.entries(current).flatMap(([key, comment]) =>
      commentAliases(comment).map((alias) => [alias, key] as const),
    ),
  );

  // A thread the map did not hold yet goes back to the cell it was on; a
  // cell-key alias the edit added is dropped.
  const changes: AliasChange[] = [];
  map.forEach((after, alias) => {
    const before = previous.get(alias) ?? startOf.get(alias);
    if (before !== after) changes.push({ alias, before, after });
  });
  if (changes.length === 0) return undefined;
  const sheetId = move.sheetId;

  return (direction) => {
    if (isFormatLocked(ydoc, dsheetId)) return;
    const undo = direction === 'undo';
    const restored = new Set<string>();
    ydoc.transact(() => {
      for (const { alias, before, after } of changes) {
        // A collaborator may have moved the thread since.
        if (map.get(alias) !== (undo ? after : before)) continue;
        const to = undo ? before : after;
        if (to === undefined) map.delete(alias);
        else map.set(alias, to);
        restored.add(alias);
      }
    });
    if (restored.size === 0) return;
    handleContentPortal?.();
    const keys = Object.fromEntries(
      threads
        .filter((t) => restored.has(t.alias))
        .map((t) => [t.alias, undo ? t.before : t.after]),
    );
    onCellPositionsChanged?.({ type: 'restore', sheetId, keys });
  };
}
