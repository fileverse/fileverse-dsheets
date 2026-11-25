import { current, isDraft } from 'immer';
import isEqual from 'lodash/isEqual';
import {
  V1_COL_PROPS,
  V1_ROW_PROPS,
  type Axis,
  type ChangeBatch,
  type Command,
  type Json,
  type MapChange,
  type TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';

/** Engine `config` keys the store keeps per row or column ID, with the store's prop names. */
const PROPS: Record<Axis, Record<string, string>> = {
  rows: V1_ROW_PROPS,
  cols: V1_COL_PROPS,
};

const ENGINE_KEYS: Record<Axis, Record<string, string>> = {
  rows: Object.fromEntries(
    Object.entries(PROPS.rows).map(([key, prop]) => [prop, key]),
  ),
  cols: Object.fromEntries(
    Object.entries(PROPS.cols).map(([key, prop]) => [prop, key]),
  ),
};

export const AXIS_CONFIG_KEYS: ReadonlySet<string> = new Set([
  ...Object.keys(PROPS.rows),
  ...Object.keys(PROPS.cols),
]);

type Entries = Record<string, unknown>;
type Config = Record<string, Entries | undefined>;

const AXES: Axis[] = ['rows', 'cols'];

const idsOf = (sheet: Sheet, axis: Axis) =>
  (axis === 'rows' ? sheet.rowIds : sheet.colIds) ?? [];

function byId(entries: Entries | undefined, ids: string[]) {
  const out = new Map<string, unknown>();
  for (const [key, value] of Object.entries(entries ?? {})) {
    const id = ids[Number(key)];
    if (id !== undefined && value != null) out.set(id, value);
  }
  return out;
}

/**
 * `setAxisProps` for the row and column settings a recipe changed, compared by
 * ID: settings the engine shifted with an insert, delete or reorder are not
 * sent again, and those of removed rows and columns are left to the store.
 */
export function axisPropCommands(before: Sheet, after: Sheet): Command[] {
  const was = (before.config ?? {}) as Config;
  const now = (after.config ?? {}) as Config;
  const commands: Command[] = [];
  for (const axis of AXES) {
    const wasIds = idsOf(before, axis);
    const nowIds = idsOf(after, axis);
    const kept = new Set(nowIds);
    const props: Array<{ id: string; prop: string; value: Json }> = [];
    for (const [key, prop] of Object.entries(PROPS[axis])) {
      if (was[key] === now[key] && wasIds === nowIds) continue;
      const old = byId(was[key], wasIds);
      const next = byId(now[key], nowIds);
      for (const [id, value] of next)
        if (!isEqual(old.get(id), value))
          props.push({ id, prop, value: value as Json });
      for (const id of old.keys())
        if (!next.has(id) && kept.has(id))
          props.push({ id, prop, value: null });
    }
    if (props.length > 0)
      commands.push({
        op: 'setAxisProps',
        tab: after.id as TabId,
        axis,
        props,
      });
  }
  return commands;
}

const splitKey = (key: string) => {
  const at = key.lastIndexOf(':');
  return [key.slice(0, at), key.slice(at + 1)] as const;
};

/** Engine `config` entries for a tab's stored row and column settings, at the positions its ID lists give. */
export function engineAxisConfig(
  stored: Record<Axis, Entries>,
  ids: Record<Axis, readonly string[]>,
): Config {
  const config: Config = {};
  for (const axis of AXES) {
    const at = new Map(ids[axis].map((id, i) => [id, i]));
    for (const [key, value] of Object.entries(stored[axis])) {
      const [id, prop] = splitKey(key);
      const engineKey = ENGINE_KEYS[axis][prop];
      const position = at.get(id);
      if (!engineKey || position === undefined || value == null) continue;
      config[engineKey] = { ...config[engineKey], [position]: value };
    }
  }
  return config;
}

/**
 * The engine's hidden-row settings as the rows hidden by hand plus the rows
 * the stored filter hides. A row marked hidden with neither mark (saved before
 * the hand mark existed) counts as hidden by hand; one a filter that is gone
 * had hidden is shown.
 */
export function hiddenRowConfig(
  config: Config,
  filterHidden: Record<number, number>,
): Config {
  const manual: Entries = { ...config.rowhidden_manual };
  const byFilter = config.rowhidden_filter ?? {};
  for (const [p, value] of Object.entries(config.rowhidden ?? {}))
    if (
      manual[p] === undefined &&
      byFilter[p] === undefined &&
      filterHidden[Number(p)] === undefined
    )
      manual[p] = value;
  return {
    rowhidden_manual: manual,
    rowhidden_filter: { ...filterHidden },
    rowhidden: { ...manual, ...filterHidden },
  };
}

/** Rebuilds a sheet's hidden rows from the hand marks and `filterHidden`; `ctx.config` too for the active sheet. */
export function setHiddenRows(
  ctx: Context,
  sheet: Sheet,
  filterHidden: Record<number, number>,
): void {
  const config = (sheet.config ?? {}) as Config;
  const next = hiddenRowConfig(config, filterHidden);
  if (Object.keys(next).every((key) => isEqual(next[key], config[key] ?? {})))
    return;
  const merged = { ...config, ...next };
  sheet.config = merged as never;
  if (sheet.id === ctx.currentSheetId) ctx.config = merged as never;
}

/** A draft's current value as a plain object, without drafting its children. */
const plain = <T>(value: T): T => (isDraft(value) ? current(value) : value);

/**
 * Writes row or column settings (`<id>:<prop>` keys, null to remove) into a
 * sheet's `config` at the positions its ID list gives, and `ctx.config` when
 * it is the active sheet. Each engine map that changes is copied once.
 */
function writeAxisProps(
  ctx: Context,
  sheet: Sheet,
  axis: Axis,
  writes: Array<[string, unknown]>,
): void {
  const at = new Map(idsOf(sheet, axis).map((id, i) => [id, i]));
  const byKey = new Map<string, Array<[number, unknown]>>();
  for (const [key, value] of writes) {
    const [id, prop] = splitKey(key);
    const engineKey = ENGINE_KEYS[axis][prop];
    const position = at.get(id);
    if (!engineKey || position === undefined) continue;
    const list = byKey.get(engineKey);
    if (list) list.push([position, value]);
    else byKey.set(engineKey, [[position, value]]);
  }
  if (byKey.size === 0) return;
  const was = plain(sheet.config ?? {}) as Config;
  let config: Config | null = null;
  for (const [engineKey, list] of byKey) {
    const old = plain(was[engineKey]);
    let entries: Entries | null = null;
    for (const [position, value] of list) {
      if (isEqual((entries ?? old)?.[position], value ?? undefined)) continue;
      entries ??= { ...old };
      if (value == null) delete entries[position];
      else entries[position] = value;
    }
    if (!entries) continue;
    config ??= { ...was };
    config[engineKey] = entries;
  }
  if (!config) return;
  sheet.config = config as never;
  if (sheet.id === ctx.currentSheetId) ctx.config = config as never;
}

const axisOf = (change: MapChange): Axis | null =>
  change.type === 'rowProps'
    ? 'rows'
    : change.type === 'colProps'
      ? 'cols'
      : null;

/** The store's row and column settings of each tab, kept from the load and from every batch. */
export class AxisPropBook {
  private readonly tabs = new Map<TabId, Record<Axis, Map<string, unknown>>>();

  private props(tab: TabId): Record<Axis, Map<string, unknown>> {
    const props = this.tabs.get(tab) ?? { rows: new Map(), cols: new Map() };
    this.tabs.set(tab, props);
    return props;
  }

  load(
    tab: TabId,
    rows: Record<string, unknown> | undefined,
    cols: Record<string, unknown> | undefined,
  ): void {
    this.tabs.set(tab, {
      rows: new Map(Object.entries(rows ?? {})),
      cols: new Map(Object.entries(cols ?? {})),
    });
  }

  note(change: MapChange): void {
    const axis = axisOf(change);
    if (!axis || change.tab === null) return;
    const props = this.props(change.tab)[axis];
    for (const key of change.deleted) props.delete(key);
    for (const [key, value] of Object.entries(change.set))
      if (value == null) props.delete(key);
      else props.set(key, value);
  }

  /** Writes that make every setting of `ids` the stored one, removing those the store does not have. */
  writesFor(tab: TabId, axis: Axis, ids: readonly string[]) {
    const stored = this.tabs.get(tab)?.[axis];
    const writes: Array<[string, unknown]> = [];
    for (const id of ids)
      for (const prop of Object.values(PROPS[axis])) {
        const key = `${id}:${prop}`;
        writes.push([key, stored?.get(key) ?? null]);
      }
    return writes;
  }
}

/** Row or column IDs a batch made shown, by tab. */
export type AddedIds = Array<{ tab: TabId; axis: Axis; ids: string[] }>;

/**
 * Writes a batch's row and column setting changes into the engine's `config`
 * of each tab, and `ctx.config` for the active one. Rows and columns in
 * `added` get exactly their settings in `book`, which the engine's own
 * insert does not know (an undone delete brings a row back).
 */
export function applyAxisPropChanges(
  ctx: Context,
  batch: ChangeBatch,
  book?: AxisPropBook,
  added: AddedIds = [],
): void {
  const writes = new Map<TabId, Record<Axis, Array<[string, unknown]>>>();
  const listOf = (tab: TabId, axis: Axis) => {
    const byAxis = writes.get(tab) ?? { rows: [], cols: [] };
    writes.set(tab, byAxis);
    return byAxis[axis];
  };
  for (const change of batch.maps) {
    const axis = axisOf(change);
    if (!axis || change.tab === null) continue;
    const list = listOf(change.tab, axis);
    for (const entry of Object.entries(change.set)) list.push(entry);
    for (const key of change.deleted) list.push([key, null]);
  }
  if (book)
    for (const { tab, axis, ids } of added) {
      const list = listOf(tab, axis);
      for (const entry of book.writesFor(tab, axis, ids)) list.push(entry);
    }
  for (const [tab, byAxis] of writes) {
    const sheet = ctx.luckysheetfile.find((s) => s.id === tab);
    if (!sheet) continue;
    for (const axis of AXES) writeAxisProps(ctx, sheet, axis, byAxis[axis]);
  }
}
