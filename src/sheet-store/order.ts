import * as Y from 'yjs';
import type { DeletedMark } from './types';

export type VisibleOrder = { ids: string[]; index: Map<string, number> };

/** Display order: the first occurrence of each ID that is not marked deleted. */
export function visibleOrder(
  raw: Y.Array<string>,
  deleted: Y.Map<unknown> | null,
): VisibleOrder {
  const ids: string[] = [];
  const index = new Map<string, number>();
  raw.forEach((id) => {
    if (index.has(id) || deleted?.has(id)) return;
    index.set(id, ids.length);
    ids.push(id);
  });
  return { ids, index };
}

export function orderFromIds(ids: string[]): VisibleOrder {
  return { ids, index: new Map(ids.map((id, i) => [id, i])) };
}

/** Raw positions of items readers skip: repeats and IDs marked deleted. */
export function hiddenRawPositions(
  raw: Y.Array<string>,
  deleted: Y.Map<unknown> | null,
): number[] {
  const seen = new Set<string>();
  const hidden: number[] = [];
  raw.forEach((id, i) => {
    if (seen.has(id) || deleted?.has(id)) hidden.push(i);
    else seen.add(id);
  });
  return hidden;
}

export function deleteRawPositions(raw: Y.Array<string>, positions: number[]) {
  const sorted = [...positions].sort((a, b) => b - a);
  for (const p of sorted) raw.delete(p, 1);
}

export const firstRawPosition = (raw: Y.Array<string>, id: string): number => {
  let found = -1;
  raw.forEach((value, i) => {
    if (found === -1 && value === id) found = i;
  });
  return found;
};

/**
 * Where to insert after `after`. A deleted anchor follows its `prev` chain to
 * the nearest row still shown; an unknown one appends at the end.
 */
export function insertPosition(
  raw: Y.Array<string>,
  deleted: Y.Map<unknown> | null,
  visible: VisibleOrder,
  after: string | null,
): { position: number; anchorMissing: boolean } {
  let anchor = after;
  let steps = 0;
  while (anchor !== null && !visible.index.has(anchor)) {
    const mark = deleted?.get(anchor) as DeletedMark | undefined;
    if (!mark || steps > (deleted?.size ?? 0)) {
      return { position: raw.length, anchorMissing: true };
    }
    anchor = mark.prev;
    steps += 1;
  }
  if (anchor === null) return { position: 0, anchorMissing: false };
  return { position: firstRawPosition(raw, anchor) + 1, anchorMissing: false };
}

export function rawPositionsOf(
  raw: Y.Array<string>,
  ids: ReadonlySet<string>,
): number[] {
  const positions: number[] = [];
  raw.forEach((id, i) => {
    if (ids.has(id)) positions.push(i);
  });
  return positions;
}

/**
 * Where a deleted ID sits among the shown ones, as the number of shown IDs
 * before it: right after the row its mark's `prev` chain reaches, provided the
 * row its `next` chain reaches comes right after that one, so a move or sort
 * that separated them leaves the ID unplaced. Marks written without `next`
 * place by `prev` alone. Marks stay, where copies of a deleted ID in the order
 * are cleaned up at different times on different devices, so every device
 * places it the same way. Undefined for an ID that is not deleted, -1 when
 * the `prev` chain reaches an ID that is neither shown nor deleted or the two
 * rows are apart.
 */
export function deletedGap(
  id: string,
  deleted: Y.Map<unknown>,
  visible: VisibleOrder,
): number | undefined {
  if (!deleted.has(id)) return undefined;
  const walk = (side: 'prev' | 'next'): number | null | undefined => {
    let at = id;
    for (let steps = 0; steps <= deleted.size; steps += 1) {
      const mark = deleted.get(at) as DeletedMark | undefined;
      if (!mark) return undefined;
      const to = mark[side];
      if (to === undefined) return null;
      if (to === null) return side === 'prev' ? -1 : visible.ids.length;
      const i = visible.index.get(to);
      if (i !== undefined) return i;
      at = to;
    }
    return undefined;
  };
  const before = walk('prev');
  if (before === undefined || before === null) return -1;
  const after = walk('next');
  if (after !== undefined && after !== null && after !== before + 1) return -1;
  return before + 1;
}

/** Nearest shown ID after `id` that is not in `removing`, or null. */
export function nextSurvivor(
  visible: VisibleOrder,
  id: string,
  removing: ReadonlySet<string>,
): string | null {
  const i = visible.index.get(id);
  if (i === undefined) return null;
  for (let j = i + 1; j < visible.ids.length; j += 1)
    if (!removing.has(visible.ids[j])) return visible.ids[j];
  return null;
}

/** Nearest shown ID before `id` that is not in `removing`, or null. */
export function previousSurvivor(
  visible: VisibleOrder,
  id: string,
  removing: ReadonlySet<string>,
): string | null {
  const i = visible.index.get(id);
  if (i === undefined) return null;
  for (let j = i - 1; j >= 0; j -= 1) {
    if (!removing.has(visible.ids[j])) return visible.ids[j];
  }
  return null;
}

/**
 * The shown run that `orderedIds` permutes, as [start, end] display
 * positions, or null when the IDs are not exactly one contiguous run.
 */
export function runOf(
  visible: VisibleOrder,
  orderedIds: string[],
): [number, number] | null {
  if (orderedIds.length === 0) return null;
  const set = new Set(orderedIds);
  if (set.size !== orderedIds.length) return null;
  let start = Infinity;
  for (const id of orderedIds) {
    const i = visible.index.get(id);
    if (i === undefined) return null;
    start = Math.min(start, i);
  }
  const end = start + orderedIds.length - 1;
  for (let i = start; i <= end; i += 1) {
    if (!set.has(visible.ids[i])) return null;
  }
  return [start, end];
}

const itemKey = (id: Y.ID) => `${id.client}:${id.clock}`;

/** IDs to move next to the copy of `anchor` that clean-up keeps: after it, or before it when `before`. */
export type Reanchor = { anchor: string; before: boolean; ids: string[] };

/**
 * IDs that were inserted next to a migrated copy of another ID that is now
 * repeated, so readers skip the copy and clean-up removes it. Two devices
 * migrating at once each push the same run of IDs, and rows one of them
 * inserted into its own run before the merge sit next to copies that lose to
 * the other run. An ID sits after its left neighbour at insert time, or
 * before its right one when it was inserted at the start; an ID inserted next
 * to one of these joins its group. Copies repeated for any other reason, such
 * as two moves of the same row, anchor nothing. Reads each Yjs item's
 * neighbours at insert time; `migrated` says whether an element was written
 * by a migration.
 */
export function insertedNextToRepeats(
  raw: Y.Array<string>,
  migrated: (client: number, clock: number) => boolean,
): Reanchor[] {
  type Element = {
    value: string;
    key: string;
    left: string | null;
    right: string | null;
  };
  const elements: Element[] = [];
  for (let item = raw._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue;
    const { client, clock } = item.id;
    const left = item.origin ? itemKey(item.origin) : null;
    const right = item.rightOrigin ? itemKey(item.rightOrigin) : null;
    (item.content.getContent() as string[]).forEach((value, k) => {
      elements.push({
        value,
        key: `${client}:${clock + k}`,
        left: k > 0 ? `${client}:${clock + k - 1}` : left,
        right,
      });
    });
  }
  const seen = new Set<string>();
  const repeats = new Set<string>();
  const anchors = new Map<string, string>();
  for (const e of elements) {
    if (seen.has(e.value)) {
      repeats.add(e.key);
      const [client, clock] = e.key.split(':').map(Number);
      if (migrated(client, clock)) anchors.set(e.key, e.value);
    }
    seen.add(e.value);
  }
  if (anchors.size === 0) return [];
  const byKey = new Map(elements.map((e) => [e.key, e]));
  const groupOf = new Map<string, string | null>();
  const resolve = (start: string): string | null => {
    const path: string[] = [];
    let group: string | null = null;
    for (let key: string | null = start; key !== null; ) {
      const known = groupOf.get(key);
      if (known !== undefined) {
        group = known;
        break;
      }
      const e = byKey.get(key);
      if (!e || repeats.has(key)) break;
      path.push(key);
      const next: string | null = e.left ?? e.right;
      if (next === null) break;
      const anchor = anchors.get(next);
      if (anchor !== undefined) {
        group = `${e.left === null ? 'before' : 'after'}:${anchor}`;
        break;
      }
      key = next;
    }
    for (const key of path) groupOf.set(key, group);
    return group;
  };
  const groups = new Map<string, Reanchor>();
  for (const e of elements) {
    if (repeats.has(e.key)) continue;
    const group = resolve(e.key);
    if (group === null) continue;
    const entry = groups.get(group) ?? {
      anchor: group.slice(group.indexOf(':') + 1),
      before: group.startsWith('before:'),
      ids: [],
    };
    entry.ids.push(e.value);
    groups.set(group, entry);
  }
  return [...groups.values()];
}
