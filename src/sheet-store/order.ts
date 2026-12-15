import * as Y from 'yjs';
import type { DeletedMark } from './types';

export type VisibleOrder = { ids: string[]; index: Map<string, number> };

/** Display order: the first occurrence of each ID that is not marked deleted. */
export function visibleOrder(
  raw: { forEach(callback: (id: string, i: number) => void): void },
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
  for (let i = 0; i < sorted.length; ) {
    // Neighbouring positions go in one call: each call searches the array.
    let length = 1;
    while (sorted[i + length] === sorted[i] - length) length += 1;
    raw.delete(sorted[i] - length + 1, length);
    i += length;
  }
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

/**
 * Inserts each of `ids` after the nearest ID before it in `previous` that is
 * still there: first when none is, last when `previous` does not hold it.
 */
export function putBack(
  raw: Y.Array<string>,
  previous: VisibleOrder,
  ids: readonly string[],
) {
  const present = new Set(raw.toArray());
  for (const id of ids) {
    const i = previous.index.get(id);
    let at = i === undefined ? raw.length : 0;
    for (let j = (i ?? 0) - 1; j >= 0; j -= 1) {
      if (present.has(previous.ids[j])) {
        at = firstRawPosition(raw, previous.ids[j]) + 1;
        break;
      }
    }
    raw.insert(at, [id]);
    present.add(id);
  }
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
 * For each ID of `removing` that is shown: the nearest shown ID before it that
 * stays, or null. One pass over the order, however many are removed.
 */
export function previousSurvivors(
  visible: VisibleOrder,
  removing: ReadonlySet<string>,
): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let survivor: string | null = null;
  for (const id of visible.ids) {
    if (removing.has(id)) out.set(id, survivor);
    else survivor = id;
  }
  return out;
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
 * IDs that were inserted next to a copy of another ID that is now repeated,
 * so readers skip the copy and clean-up removes it. Two devices migrating, or
 * seeding a new sheet, each push the same run of IDs, and rows one of them
 * inserted into its own run before the merge sit next to copies that lose to
 * the other run. An ID sits after its left neighbour at insert time, or
 * before its right one when it was inserted at the start; an ID inserted next
 * to one of these joins its group. Copies repeated for any other reason, such
 * as two moves of the same row, anchor nothing. Reads each Yjs item's
 * neighbours at insert time; `sharedRun` says whether an element was written
 * by a migration or a seed.
 */
export function insertedNextToRepeats(
  raw: Y.Array<string>,
  sharedRun: (client: number, clock: number) => boolean,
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
      if (sharedRun(client, clock)) anchors.set(e.key, e.value);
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

/** The order array as clean-up would leave it after making `moves`, worked out without writing. */
export function reanchored(
  raw: Y.Array<string>,
  moves: readonly Reanchor[],
): string[] {
  let ids = raw.toArray();
  for (const move of moves) {
    const moving = new Set(move.ids);
    ids = ids.filter((id) => !moving.has(id));
    ids.splice(
      ids.indexOf(move.anchor) + (move.before ? 0 : 1),
      0,
      ...move.ids,
    );
  }
  return ids;
}
