import * as Y from 'yjs';
import type { FormulaResolver } from '../formula/convert';
import { scanReferences } from '../formula/scan';
import { migratedAxisId, migratedAxisIndex } from '../ids';
import {
  STORE_FORMAT,
  cellKey,
  formatKey,
  tabTypeName,
  workbookTypeName,
  writtenByMigration,
} from '../layout';
import { sameJson } from '../json';
import { STORE_ORIGINS } from '../origins';
import type { Axis, TabId } from '../types';
import {
  v1CellPosition,
  v1CommentAnchorsName,
  v1DefinedNamesName,
  v1KeyPosition,
} from './read-v1';
import { V1_STYLE_KEYS, splitV1Cell } from './to-v2';

export type InboxSkip = {
  /** Null for a write outside the migrated tabs: a new v1 sheet, a comment anchor or a defined name. */
  tab: TabId | null;
  /**
   * `grid-size`: this write changed the tab's row or column count, so the tab
   * takes no more v1 writes. `blocked`: the tab was blocked earlier.
   * `refers-to-blocked`: formulas that name a blocked tab. `out-of-range`:
   * cells too far past the migrated grid to add rows or columns for.
   * `not-replayed`: a v1 write other than a cell or the grid size, such as a
   * link, a merge, a rename or a new sheet; `kind` names the v1 key and
   * `cells` counts the entries written.
   */
  reason:
    | 'grid-size'
    | 'blocked'
    | 'refers-to-blocked'
    | 'out-of-range'
    | 'not-replayed';
  kind?: string;
  cells: number;
};

/**
 * One v1 cell write: `key` is its v1 celldata key, `state` the v1 entry it
 * saw. `guarded` marks a clear found by catch-up, which keeps style keys a v2
 * user wrote since.
 */
type V1Change = {
  key: string;
  state: string;
  r: number;
  c: number;
  after: unknown;
  guarded?: boolean;
};

/** The v1 entry state a device handled for one key, and the v2 items (content and style keys) it left. */
type Handled = { v1: string; v2?: string[] };

const GRID_KEYS = ['row', 'column'];
const HANDLED_TYPE = 'v1Handled';
/** v1 keys derived from other data, never worth counting. */
const DERIVED_KEYS = new Set(['calcChain']);
const MAX_APPEND = 1000;
const blockedKey = (tab: TabId) => `v1Blocked:${tab}`;

const itemId = (id: Y.ID) => `${id.client}:${id.clock}`;
const stateOf = (item: Y.Item) => `${itemId(item.id)}:${item.deleted ? 1 : 0}`;

type InboxOptions = { onSkip?: (skip: InboxSkip) => void };

/**
 * Replays into v2 the v1 cell edits written after migration, by clients too
 * old for the format gate or by edits made offline before a device saw the
 * migration. Each cell is replayed into the cell the old client saw, with its
 * own style. v1 changes a tab's row or column count when it inserts or
 * deletes rows or columns, which rewrites cells under new positions, so a
 * write that changes the count blocks the tab: no v1 write to it is replayed
 * from then on, from any old client, nor any v1 formula that names it. Range
 * formatting, structure and other sheet data are never replayed. Every
 * skipped cell, and every other v1 write, is reported through `onSkip`.
 *
 * It can attach at any time: it starts once the migration is in the document,
 * and then catches up on the cell edits and grid sizes no device has handled
 * yet, such as those a new device's first sync brings. It catches up again
 * when v1 sheets arrive, and when another migration's state vector wins over
 * the one it read. Each device records what it handled, in the same
 * transaction, so a device never replays what it has seen recorded. Two
 * devices replaying the same write before they see each other's record both
 * write it, and the later replay can land over a v2 edit made in between.
 * Catch-up cannot tell when a v1 clear or grid write happened: it clears a
 * v2 cell only when nothing has written it since v1 last did, keeps style
 * keys written since, and blocks a tab on any unhandled row or column count.
 * Other v1 writes are counted only when seen live.
 */
export function watchV1Inbox(
  doc: Y.Doc,
  root: string,
  options: InboxOptions = {},
): () => void {
  const meta = doc.getMap<unknown>(workbookTypeName(root, 'meta'));
  const ready = () =>
    meta.get('format') === STORE_FORMAT &&
    Array.isArray(meta.get('v1StateVector'));
  if (ready()) return startInbox(doc, root, meta, options);
  const wait = () => {
    if (!ready()) return;
    meta.unobserve(wait);
    stop = startInbox(doc, root, meta, options);
  };
  let stop = () => meta.unobserve(wait);
  meta.observe(wait);
  return () => stop();
}

function startInbox(
  doc: Y.Doc,
  root: string,
  meta: Y.Map<unknown>,
  options: InboxOptions,
): () => void {
  const handled = doc.getMap<unknown>(workbookTypeName(root, HANDLED_TYPE));
  const handledKey = (tab: TabId, key: string) => `${tab}|${key}`;
  const wasHandled = (tab: TabId, key: string, item: Y.Item | undefined) =>
    !!item &&
    (handled.get(handledKey(tab, key)) as Handled | undefined)?.v1 ===
      stateOf(item);
  let covered = new Map<number, number>();
  let links: Array<{ index: number; v1Id: string | null; tab: string }> = [];
  /** Reads the winning migration's state vector and tab links. */
  const readMigration = () => {
    covered = new Map(meta.get('v1StateVector') as Array<[number, number]>);
    links = (meta.get('v1Tabs') as typeof links) ?? [];
  };
  readMigration();
  const v1 = doc.getArray<unknown>(root);

  const tabOf = (sheet: Y.Map<unknown>): TabId | null => {
    const id = sheet.get('id');
    const byId = links.filter((l) => l.v1Id !== null && l.v1Id === String(id));
    if (byId.length === 1) return byId[0].tab;
    const index = v1.toArray().indexOf(sheet);
    return links.find((l) => l.index === index)?.tab ?? null;
  };

  /** Whether a key change came after the migration, rather than before it from a client the migration had not seen. */
  const afterMigration = <T>(
    map: Y.Map<T>,
    key: string,
    action: string,
  ): boolean => {
    if (action === 'delete') return true;
    const entry = map._map.get(key);
    return !entry || entry.id.clock >= (covered.get(entry.id.client) ?? 0);
  };

  /** Whether an inserted v1 item came after the migration. */
  const itemAfterMigration = (item: Y.Item) =>
    item.id.clock >= (covered.get(item.id.client) ?? 0);

  /** The v1 sheet a type sits in, and the sheet key it sits under (null for the sheet itself). */
  const placeOf = (
    type: Y.AbstractType<unknown>,
  ): { sheet: Y.Map<unknown>; key: string | null } | null => {
    let key: string | null = null;
    let current = type;
    while (current._item) {
      const parent = current._item.parent as Y.AbstractType<unknown>;
      if (parent === v1)
        return current instanceof Y.Map ? { sheet: current, key } : null;
      key = current._item.parentSub;
      current = parent;
    }
    return null;
  };

  const axisTypes = (tab: TabId, axis: Axis) => ({
    order: doc.getArray<string>(tabTypeName(root, tab, axis)),
    deleted: doc.getMap<unknown>(
      tabTypeName(root, tab, axis === 'rows' ? 'deletedRows' : 'deletedCols'),
    ),
  });

  /** Every ID an axis has held: shown, repeated or marked deleted. */
  const knownIds = (tab: TabId, axis: Axis) => {
    const { order, deleted } = axisTypes(tab, axis);
    return new Set([...order.toArray(), ...deleted.keys()]);
  };

  const resolver = (): FormulaResolver => {
    const known = new Map<string, Record<Axis, Set<string>>>();
    const axisIds = (tab: TabId) => {
      if (!known.has(tab)) {
        known.set(tab, {
          rows: knownIds(tab, 'rows'),
          cols: knownIds(tab, 'cols'),
        });
      }
      return known.get(tab)!;
    };
    const sheets = v1
      .toArray()
      .filter((s): s is Y.Map<unknown> => s instanceof Y.Map);
    const named = sheets.map((s) => ({ name: s.get('name'), tab: tabOf(s) }));
    return {
      tabIdByName: (name) => named.find((n) => n.name === name)?.tab ?? null,
      tabNameById: (id) => {
        const name = named.find((n) => n.tab === id)?.name;
        return typeof name === 'string' ? name : null;
      },
      tabNames: () =>
        named
          .map((n) => n.name)
          .filter((n): n is string => typeof n === 'string'),
      idAt: (tab, axis, index) => {
        const id = migratedAxisId(index);
        return axisIds(tab)[axis].has(id) ? id : null;
      },
      indexOf: (tab, axis, id) => {
        const index = migratedAxisIndex(id);
        return index >= 0 && axisIds(tab)[axis].has(id) ? index : -1;
      },
    };
  };

  /** Whether a v1 cell's formula names a blocked tab, whose v1 positions no longer match v2. */
  const namesBlockedTab = (value: unknown, resolve: FormulaResolver) => {
    const f =
      value !== null && typeof value === 'object'
        ? (value as { f?: unknown }).f
        : undefined;
    if (typeof f !== 'string' || f.length === 0) return false;
    return scanReferences(f, resolve.tabNames()).some((span) => {
      const tab = span.sheet === null ? null : resolve.tabIdByName(span.sheet);
      return tab !== null && meta.has(blockedKey(tab));
    });
  };

  /**
   * Makes sure the migrated row or column at `index` exists, appending the
   * missing IDs up to it when an old client wrote past the migrated grid.
   * Two devices appending the same IDs leave repeats, which clean-up removes.
   */
  const reacher = (tab: TabId) => {
    const axes = new Map<Axis, { ids: Set<string>; extent: number }>();
    return (axis: Axis, index: number): boolean => {
      if (!axes.has(axis)) {
        const ids = knownIds(tab, axis);
        let extent = 0;
        for (const id of ids)
          extent = Math.max(extent, migratedAxisIndex(id) + 1);
        axes.set(axis, { ids, extent });
      }
      const state = axes.get(axis)!;
      const id = migratedAxisId(index);
      if (state.ids.has(id)) return true;
      if (index - state.extent >= MAX_APPEND) return false;
      const added =
        index < state.extent
          ? [id]
          : Array.from({ length: index - state.extent + 1 }, (_, k) =>
              migratedAxisId(state.extent + k),
            );
      axisTypes(tab, axis).order.push(added);
      for (const a of added) state.ids.add(a);
      state.extent = Math.max(state.extent, index + 1);
      return true;
    };
  };

  const put = (map: Y.Map<unknown>, key: string, value: unknown) => {
    if (value === undefined) {
      if (map.has(key)) map.delete(key);
    } else if (!sameJson(map.get(key), value)) {
      map.set(key, value);
    }
  };

  /** Notes that this v1 write was handled, and which v2 items it left. */
  const record = (tab: TabId, key: string, state: string, left?: string[]) => {
    const value: Handled = { v1: state };
    if (left && left.length > 0) value.v2 = left;
    put(handled, handledKey(tab, key), value);
  };

  /** Whether a v2 item was written by a migration of this sheet or left by the last replay of its v1 key. */
  const owned = (item: Y.Item, last: Handled | undefined) =>
    writtenByMigration(meta, item.id.client, item.id.clock) ||
    (last?.v2?.includes(itemId(item.id)) ?? false);

  const replay = (tab: TabId, changes: V1Change[]) => {
    const resolve = resolver();
    const reach = reacher(tab);
    const v2Cells = doc.getMap<unknown>(tabTypeName(root, tab, 'cells'));
    const v2Results = doc.getMap<unknown>(tabTypeName(root, tab, 'results'));
    const v2Format = doc.getMap<unknown>(tabTypeName(root, tab, 'format'));
    let refersToBlocked = 0;
    let outOfRange = 0;
    doc.transact(() => {
      for (const change of changes) {
        const row = migratedAxisId(change.r);
        const col = migratedAxisId(change.c);
        const key = cellKey(row, col);
        if (namesBlockedTab(change.after, resolve)) {
          refersToBlocked += 1;
          record(tab, change.key, change.state);
          continue;
        }
        const { content, result, format } = splitV1Cell(
          change.after,
          tab,
          resolve,
        );
        if (
          (content || result || Object.keys(format).length > 0) &&
          !(reach('rows', change.r) && reach('cols', change.c))
        ) {
          outOfRange += 1;
          record(tab, change.key, change.state);
          continue;
        }
        const last = handled.get(handledKey(tab, change.key)) as
          | Handled
          | undefined;
        const left: string[] = [];
        const keep = (item: Y.Item | undefined) => {
          if (item && !item.deleted) left.push(itemId(item.id));
        };
        put(v2Cells, key, content);
        put(v2Results, key, result);
        keep(v2Cells._map.get(key));
        for (const prop of V1_STYLE_KEYS) {
          const fkey = formatKey(row, col, prop);
          const item = v2Format._map.get(fkey);
          if (change.guarded && item && !item.deleted && !owned(item, last))
            continue;
          put(v2Format, fkey, format[prop]);
          keep(v2Format._map.get(fkey));
        }
        record(tab, change.key, change.state, left);
      }
    }, STORE_ORIGINS.inbox);
    if (refersToBlocked > 0)
      options.onSkip?.({
        tab,
        reason: 'refers-to-blocked',
        cells: refersToBlocked,
      });
    if (outOfRange > 0)
      options.onSkip?.({ tab, reason: 'out-of-range', cells: outOfRange });
  };

  const handler = (
    events: Array<Y.YEvent<Y.AbstractType<unknown>>>,
    tr: Y.Transaction,
  ) => {
    if (tr.origin === STORE_ORIGINS.migration) return;
    const resized = new Set<TabId>();
    const writes = new Map<TabId, V1Change[]>();
    const sameGrid: Array<{ tab: TabId; key: string; state: string }> = [];
    let sheetsArrived = false;
    const notReplayed = new Map<string, InboxSkip>();
    const skip = (tab: TabId | null, kind: string, cells: number) => {
      if (cells === 0) return;
      const id = `${tab}|${kind}`;
      const entry = notReplayed.get(id) ?? {
        tab,
        reason: 'not-replayed',
        kind,
        cells: 0,
      };
      entry.cells += cells;
      notReplayed.set(id, entry);
    };
    const write = (
      tab: TabId,
      cells: Y.Map<unknown>,
      key: string,
      entry: unknown,
    ) => {
      const item = cells._map.get(key);
      if (!item || wasHandled(tab, key, item)) return;
      addWrite(writes, tab, key, item, entry);
    };
    for (const event of events) {
      const target = event.target;
      if (target === v1) {
        if (event.changes.added.size > 0) sheetsArrived = true;
        let sheets = event.changes.deleted.size;
        event.changes.added.forEach((item) => {
          if (itemAfterMigration(item)) sheets += item.length;
        });
        skip(null, 'sheet', sheets);
        continue;
      }
      const place = placeOf(target);
      if (!place) continue;
      const tab = tabOf(place.sheet);
      if (tab === null) continue;
      if (place.key === null) {
        event.keys.forEach((change, key) => {
          if (!afterMigration(place.sheet, key, change.action)) return;
          if (GRID_KEYS.includes(key)) {
            const item = place.sheet._map.get(key);
            if (wasHandled(tab, key, item)) return;
            const unchanged =
              change.action === 'update' &&
              sameJson(change.oldValue, place.sheet.get(key));
            if (!unchanged) resized.add(tab);
            else if (item) sameGrid.push({ tab, key, state: stateOf(item) });
          } else if (key === 'celldata') {
            const cells = place.sheet.get(key);
            if (cells instanceof Y.Map)
              cells.forEach((entry, k) => write(tab, cells, k, entry));
            else skip(tab, key, 1);
          } else if (!DERIVED_KEYS.has(key)) {
            skip(tab, key, 1);
          }
        });
        continue;
      }
      if (DERIVED_KEYS.has(place.key)) continue;
      if (place.key === 'celldata' && target instanceof Y.Map) {
        event.keys.forEach((change, key) => {
          if (!afterMigration(target, key, change.action)) return;
          const cleared = change.action === 'delete';
          write(tab, target, key, cleared ? change.oldValue : target.get(key));
        });
        continue;
      }
      let entries = 0;
      if (target instanceof Y.Map) {
        event.keys.forEach((change, key) => {
          if (afterMigration(target, key, change.action)) entries += 1;
        });
      } else {
        entries = event.changes.deleted.size;
        event.changes.added.forEach((item) => {
          if (itemAfterMigration(item)) entries += item.length;
        });
      }
      skip(tab, place.key, entries);
    }
    if (sameGrid.length > 0) {
      doc.transact(() => {
        for (const { tab, key, state } of sameGrid) record(tab, key, state);
      }, STORE_ORIGINS.inbox);
    }
    apply(resized, writes);
    for (const entry of notReplayed.values()) options.onSkip?.(entry);
    if (sheetsArrived) catchUp();
  };

  /** `entry` is the v1 value, or for a clear the value before it when known; a clear with none is placed by its key. */
  const addWrite = (
    writes: Map<TabId, V1Change[]>,
    tab: TabId,
    key: string,
    item: Y.Item,
    entry: unknown,
    guarded = false,
  ) => {
    const pos = v1CellPosition(key, entry);
    if (!pos) return;
    const changes = writes.get(tab) ?? [];
    changes.push({
      key,
      state: stateOf(item),
      r: pos[0],
      c: pos[1],
      after: item.deleted
        ? undefined
        : (entry as { v?: unknown } | undefined)?.v,
      guarded,
    });
    writes.set(tab, changes);
  };

  /** Blocks the resized tabs, then replays the cell writes of the others. */
  const apply = (resized: Set<TabId>, writes: Map<TabId, V1Change[]>) => {
    for (const tab of resized) {
      if (meta.has(blockedKey(tab))) continue;
      doc.transact(() => meta.set(blockedKey(tab), 1), STORE_ORIGINS.inbox);
      options.onSkip?.({
        tab,
        reason: 'grid-size',
        cells: writes.get(tab)?.length ?? 0,
      });
      writes.delete(tab);
    }
    for (const [tab, changes] of writes) {
      if (meta.has(blockedKey(tab))) {
        options.onSkip?.({ tab, reason: 'blocked', cells: changes.length });
        continue;
      }
      replay(tab, changes);
    }
  };

  /** Handles the v1 cell edits and grid sizes already in the document that no device has handled. */
  const catchUp = () => {
    const resized = new Set<TabId>();
    const writes = new Map<TabId, V1Change[]>();
    v1.forEach((sheet) => {
      if (!(sheet instanceof Y.Map)) return;
      const tab = tabOf(sheet);
      if (tab === null || meta.has(blockedKey(tab))) return;
      for (const key of GRID_KEYS) {
        const item = sheet._map.get(key);
        if (item && itemAfterMigration(item) && !wasHandled(tab, key, item))
          resized.add(tab);
      }
      const cells = sheet.get('celldata');
      if (!(cells instanceof Y.Map)) return;
      const v2Cells = doc.getMap<unknown>(tabTypeName(root, tab, 'cells'));
      cells._map.forEach((item, key) => {
        if (wasHandled(tab, key, item)) return;
        if (!item.deleted) {
          if (itemAfterMigration(item))
            addWrite(writes, tab, key, item, cells.get(key));
          return;
        }
        const pos = v1KeyPosition(key);
        if (!pos) return;
        const v2 = v2Cells._map.get(
          cellKey(migratedAxisId(pos[0]), migratedAxisId(pos[1])),
        );
        if (!v2 || v2.deleted) return;
        const last = handled.get(handledKey(tab, key)) as Handled | undefined;
        if (owned(v2, last)) addWrite(writes, tab, key, item, undefined, true);
      });
    });
    apply(resized, writes);
  };

  const workbookMaps = (
    [
      ['commentAnchors', v1CommentAnchorsName(root)],
      ['definedNames', v1DefinedNamesName(root)],
    ] as const
  ).map(([kind, name]) => {
    const map = doc.getMap<unknown>(name);
    const observer = (event: Y.YMapEvent<unknown>, tr: Y.Transaction) => {
      if (tr.origin === STORE_ORIGINS.migration) return;
      let cells = 0;
      event.keys.forEach((change, key) => {
        if (afterMigration(map, key, change.action)) cells += 1;
      });
      if (cells > 0)
        options.onSkip?.({ tab: null, reason: 'not-replayed', kind, cells });
    };
    map.observe(observer);
    return () => map.unobserve(observer);
  });
  const onMeta = (event: Y.YMapEvent<unknown>) => {
    if (
      !event.keysChanged.has('v1StateVector') &&
      !event.keysChanged.has('v1Tabs')
    )
      return;
    readMigration();
    catchUp();
  };
  v1.observeDeep(handler);
  meta.observe(onMeta);
  catchUp();
  return () => {
    v1.unobserveDeep(handler);
    meta.unobserve(onMeta);
    for (const stop of workbookMaps) stop();
  };
}
