import type { CommentAnchorMove, CommentAnchorRestore } from '../settings';

/**
 * Build oldIndex → newIndex for a contiguous block move (row or column drag).
 * `targetIndex` is the insertion index *after* the block has been removed,
 * matching the splice used on the sheet data.
 */
export function buildBlockMoveIndexMap(
  length: number,
  sourceStart: number,
  moveCount: number,
  targetIndex: number,
): Record<number, number> {
  if (length <= 0 || moveCount <= 0) return {};
  const order = Array.from({ length }, (_, i) => i);
  const moved = order.splice(sourceStart, moveCount);
  let insertAt = targetIndex;
  if (insertAt < 0) insertAt = 0;
  if (insertAt > order.length) insertAt = order.length;
  order.splice(insertAt, 0, ...moved);
  const map: Record<number, number> = {};
  order.forEach((oldIdx, newIdx) => {
    map[oldIdx] = newIdx;
  });
  return map;
}

export function getSheetCommentKeyPrefixes(
  sheet: { id?: string; order?: number } | null | undefined,
  sheetIndex: number,
): string[] {
  const keys = new Set<string>();
  if (sheet?.id != null && String(sheet.id).length > 0) {
    keys.add(String(sheet.id));
  }
  if (typeof sheet?.order === 'number') {
    keys.add(String(sheet.order));
  }
  if (Number.isFinite(sheetIndex)) {
    keys.add(String(sheetIndex));
  }
  return [...keys];
}

let log: CommentAnchorMove[] | null = null;

/** Collects the anchor moves of one run of a recorded recipe; null stops collecting. */
export function setAnchorMoveLog(moves: CommentAnchorMove[] | null): void {
  log = moves;
}

/** One user action's thread moves, kept across the runs of its recipe. */
export type AnchorAction = {
  restores: CommentAnchorRestore[];
  /** The threads have moved; a later run must not move them again. */
  done: boolean;
};

let action: AnchorAction | null = null;

/**
 * Runs one recipe of an action. React can run a state updater again (rebasing
 * updates of different priority), and a thread move read from the anchors it
 * already wrote would move twice. `null` for recipes undo does not cover.
 */
export function runWithAnchorMoves(
  next: AnchorAction | null,
  run: () => void,
): void {
  // A recipe can run inside another one.
  const outer = action;
  action = next;
  try {
    run();
    if (next) next.done = true;
  } finally {
    action = outer;
  }
}

export function notifyCommentAnchorMove(
  ctx: {
    hooks?: {
      afterCommentAnchorMove?: (
        move: CommentAnchorMove,
      ) => CommentAnchorRestore | void;
    };
  },
  move: CommentAnchorMove,
): void {
  log?.push(move);
  if (action?.done) return;
  const fn = ctx.hooks?.afterCommentAnchorMove;
  if (!fn) return;
  // Must run in the same turn as the row/column splice. A microtask lets
  // ydoc cell persist encode *before* remapped anchors are written, so
  // viewers load new cells with stale comment positions.
  try {
    const restore = fn(move);
    if (restore) action?.restores.push(restore);
  } catch (err) {
    console.error('[comments] afterCommentAnchorMove failed', err);
  }
}
