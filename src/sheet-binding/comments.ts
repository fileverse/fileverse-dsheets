import isEqual from 'lodash/isEqual';
import type {
  ChangeBatch,
  Command,
  Json,
  MapChange,
  TabId,
} from '../sheet-store';
import type { RecipeEdit } from '../sheet-engine/react/components/Workbook/store-binding';
import type { PositionIndex } from './position-index';

/** A comment thread's aliases (its ID and content hash) and the cell key it was made on. */
export type CommentThreadRef = { aliases: string[]; key: string };

/** Where a comment thread sits: a cell by its tab, row and column IDs, or no cell. */
type Anchor = { tab: TabId; row: string; col: string } | { detached: true };

const isCell = (a: unknown): a is { tab: TabId; row: string; col: string } =>
  typeof a === 'object' &&
  a !== null &&
  typeof (a as Record<string, unknown>).tab === 'string' &&
  typeof (a as Record<string, unknown>).row === 'string' &&
  typeof (a as Record<string, unknown>).col === 'string';

/** The key a detached thread is listed under, as v1 detaches a thread whose cell is deleted. */
const detachedKey = (alias: string) => `WITHOUT_CELL_${alias}`;

/**
 * `<tab>_<row>_<col>` as a tab ID and 0-based positions, or null. With the tab
 * order given, a prefix that is no tab ID but a whole number names the tab at
 * that position, and a two-part `<row>_<col>` names the first tab.
 */
export function parseKey(
  key: string,
  tabs?: readonly TabId[],
): { tab: string; r: number; c: number } | null {
  const parts = key.split('_');
  if (parts.length < 2) return null;
  const r = Number(parts.at(-2));
  const c = Number(parts.at(-1));
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0)
    return null;
  if (parts.length === 2) {
    const first = tabs?.[0];
    return first === undefined ? null : { tab: first, r, c };
  }
  const prefix = parts.slice(0, -2).join('_');
  if (tabs && !tabs.includes(prefix) && /^\d+$/.test(prefix)) {
    const named = tabs[Number(prefix)];
    return named === undefined ? null : { tab: named, r, c };
  }
  return { tab: prefix, r, c };
}

/** The store's comment anchors, kept from the load and from every batch. */
export class CommentBook {
  private anchors = new Map<string, Anchor>();

  load(anchors: Record<string, unknown>): void {
    this.anchors = new Map(Object.entries(anchors) as Array<[string, Anchor]>);
  }

  /** Records a batch's anchor changes; true when the change was one. */
  note(change: MapChange): boolean {
    if (change.type !== 'commentAnchors') return false;
    for (const id of change.deleted) this.anchors.delete(id);
    for (const [id, value] of Object.entries(change.set)) {
      if (value) this.anchors.set(id, value as Anchor);
      else this.anchors.delete(id);
    }
    return true;
  }

  has(alias: string): boolean {
    return this.anchors.has(alias);
  }

  /**
   * Each thread's cell key (`<tab>_<row>_<col>`) at the positions the index
   * shows. A thread whose cell is not shown (its row, column or tab deleted)
   * or that has no cell is listed as `WITHOUT_CELL_<alias>`; it comes back to
   * its cell if the delete is undone.
   */
  keys(index: PositionIndex, tabs: readonly TabId[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [alias, anchor] of this.anchors) {
      if (!isCell(anchor) || !tabs.includes(anchor.tab)) {
        out[alias] = detachedKey(alias);
        continue;
      }
      const r = index.indexOf(anchor.tab, 'rows', anchor.row);
      const c = index.indexOf(anchor.tab, 'cols', anchor.col);
      out[alias] =
        r < 0 || c < 0 ? detachedKey(alias) : `${anchor.tab}_${r}_${c}`;
    }
    return out;
  }

  /**
   * Anchors for the aliases of threads, the thread being the unit: when any
   * alias has an anchor, each alias whose anchor is missing or differs takes
   * that of the thread's first alias that has one; when none has, all take the
   * cell the key names at the positions the index shows.
   */
  firstAnchors(
    threads: CommentThreadRef[],
    index: PositionIndex,
    tabs?: readonly TabId[],
  ): Record<string, Json> {
    const out: Record<string, Json> = {};
    for (const { aliases, key } of threads) {
      let anchor: Anchor | undefined;
      for (const alias of aliases) {
        anchor = this.anchors.get(alias);
        if (anchor) break;
      }
      if (!anchor) {
        const cell = parseKey(key, tabs);
        const row = cell && index.idAt(cell.tab, 'rows', cell.r);
        const col = cell && index.idAt(cell.tab, 'cols', cell.c);
        if (cell && row && col) anchor = { tab: cell.tab, row, col };
      }
      if (!anchor) continue;
      for (const alias of aliases)
        if (!isEqual(this.anchors.get(alias), anchor))
          out[alias] = anchor as Json;
    }
    return out;
  }

  /**
   * Anchor commands for the cells a recipe moved: a thread in the moved block
   * follows it, and one on a cell the block lands on is detached, as in v1.
   * Inserts, deletes and row or column drags need none: anchors name IDs.
   */
  moveCommands(edit: RecipeEdit): Command[] {
    const commands: Command[] = [];
    for (const move of edit.anchorMoves ?? []) {
      if (move.type !== 'cells') continue;
      const before = edit.before.find((s) => s.id === move.sheetId);
      const after = edit.after.find((s) => s.id === move.sheetId);
      if (!before?.rowIds || !before.colIds || !after?.rowIds || !after.colIds)
        continue;
      const { source, target } = move;
      const within = (
        r: number,
        c: number,
        box: { row: [number, number]; column: [number, number] },
      ) =>
        r >= box.row[0] &&
        r <= box.row[1] &&
        c >= box.column[0] &&
        c <= box.column[1];
      const moved = new Set<string>();
      const set = (id: string, value: Anchor) =>
        commands.push({
          op: 'setWorkbookEntry',
          type: 'commentAnchors',
          id,
          value: value as Json,
        });
      for (const [alias, anchor] of this.anchors) {
        if (!isCell(anchor) || anchor.tab !== move.sheetId) continue;
        const r = before.rowIds.indexOf(anchor.row);
        const c = before.colIds.indexOf(anchor.col);
        if (r < 0 || c < 0 || !within(r, c, source)) continue;
        const row = after.rowIds[target.row[0] + r - source.row[0]];
        const col = after.colIds[target.column[0] + c - source.column[0]];
        if (!row || !col) continue;
        moved.add(alias);
        set(alias, { tab: anchor.tab, row, col });
      }
      for (const [alias, anchor] of this.anchors) {
        if (moved.has(alias) || !isCell(anchor) || anchor.tab !== move.sheetId)
          continue;
        const r = after.rowIds.indexOf(anchor.row);
        const c = after.colIds.indexOf(anchor.col);
        if (r >= 0 && c >= 0 && within(r, c, target))
          set(alias, { detached: true });
      }
    }
    return commands;
  }
}

/** True when a batch can change where threads sit: their anchors, or any order. */
export const movesAnchors = (batch: ChangeBatch): boolean =>
  batch.orders.length > 0 ||
  batch.maps.some((change) => change.type === 'commentAnchors');
