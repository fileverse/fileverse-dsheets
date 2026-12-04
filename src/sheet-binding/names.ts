import { current, isDraft } from 'immer';
import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import type {
  AxisPoint,
  ChangeBatch,
  Command,
  Json,
  MapChange,
  TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { DefinedName, Sheet } from '../sheet-engine/core/types';
import { definedNamePattern } from '../sheet-engine/core/modules/formula-common';
import type { CellId } from './apply-batch';
import type { PositionIndex } from './position-index';

type StoredName = {
  name?: unknown;
  ref?: {
    t?: unknown;
    tab?: unknown;
    r1?: AxisPoint;
    c1?: AxisPoint;
    r2?: AxisPoint;
    c2?: AxisPoint;
  };
  scope?: unknown;
  localSheetId?: unknown;
  comment?: unknown;
};

/** The store's defined names, kept from the load and from every batch. */
export class NameBook {
  private names = new Map<string, StoredName>();

  load(names: Record<string, unknown>): void {
    this.names = new Map(Object.entries(names) as Array<[string, StoredName]>);
  }

  /** Records a batch's name changes; returns the names they touch, before and after. */
  note(change: MapChange): string[] {
    if (change.type !== 'names') return [];
    const touched = new Set<string>();
    const touch = (stored: StoredName | null | undefined) => {
      if (typeof stored?.name === 'string') touched.add(stored.name);
    };
    for (const id of change.deleted) {
      touch(this.names.get(id));
      this.names.delete(id);
    }
    for (const [id, value] of Object.entries(change.set)) {
      touch(this.names.get(id));
      touch(value as StoredName | null);
      if (value) this.names.set(id, value as StoredName);
      else this.names.delete(id);
    }
    return [...touched];
  }

  /** Every stored name's entry ID and name, shown or not. */
  list(): Array<[string, string]> {
    return [...this.names]
      .filter(([, stored]) => typeof stored.name === 'string')
      .map(([id, stored]) => [id, stored.name as string]);
  }

  /**
   * The engine's list: each name whose range is on a shown tab, at the
   * positions the index shows, by name. A name whose range was deleted, or
   * whose tab or scope tab is not shown, is left out; it comes back if that
   * is undone.
   */
  engineNames(index: PositionIndex, tabs: readonly TabId[]): DefinedName[] {
    const out: DefinedName[] = [];
    for (const [id, stored] of this.names) {
      const ref = stored.ref;
      const tab = ref?.tab;
      if (
        typeof stored.name !== 'string' ||
        ref?.t !== 'range' ||
        typeof tab !== 'string' ||
        !tabs.includes(tab) ||
        (typeof stored.localSheetId === 'string' &&
          !tabs.includes(stored.localSheetId))
      )
        continue;
      const at = (axis: 'rows' | 'cols', point: AxisPoint | undefined) =>
        typeof point === 'number'
          ? point
          : typeof point === 'string'
            ? index.indexOf(tab, axis, point)
            : -1;
      const row = [at('rows', ref.r1), at('rows', ref.r2)];
      const column = [at('cols', ref.c1), at('cols', ref.c2)];
      if ([...row, ...column].some((p) => p < 0)) continue;
      const dn: DefinedName = {
        id,
        name: stored.name,
        sheetId: tab,
        range: {
          row: [Math.min(...row), Math.max(...row)],
          column: [Math.min(...column), Math.max(...column)],
        },
        scope: stored.scope === 'sheet' ? 'sheet' : 'workbook',
      };
      if (typeof stored.localSheetId === 'string')
        dn.localSheetId = stored.localSheetId;
      if (typeof stored.comment === 'string') dn.comment = stored.comment;
      out.push(dn);
    }
    return out.sort(
      (x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id),
    );
  }
}

/** A row or column ID at a position, or the position itself past the last one. */
const pointAt = (ids: readonly string[], p: number): AxisPoint => ids[p] ?? p;

function storedName(dn: DefinedName, sheet: Sheet): Json {
  const rows = sheet.rowIds ?? [];
  const cols = sheet.colIds ?? [];
  const value: Record<string, Json> = {
    name: dn.name,
    ref: {
      t: 'range',
      tab: dn.sheetId,
      r1: pointAt(rows, dn.range.row[0]),
      c1: pointAt(cols, dn.range.column[0]),
      r2: pointAt(rows, dn.range.row[1]),
      c2: pointAt(cols, dn.range.column[1]),
    },
    scope: dn.scope ?? 'workbook',
  };
  if (dn.localSheetId != null) value.localSheetId = dn.localSheetId;
  if (dn.comment != null) value.comment = dn.comment;
  return value;
}

/**
 * Name commands for a recipe that changed the engine's list. A name on a tab
 * whose rows or columns the recipe inserted, deleted or moved was shifted by
 * the engine; the store repairs it itself, so only its removal is written (the
 * engine drops a name whose whole range is deleted). A name the recipe dropped
 * with its tab is removed in the same undo step.
 */
export function nameCommands(
  before: DefinedName[],
  after: DefinedName[],
  sheets: Sheet[],
  shifted: ReadonlySet<string>,
): Command[] {
  const commands: Command[] = [];
  const set = (id: string, value: Json) =>
    commands.push({ op: 'setWorkbookEntry', type: 'names', id, value });
  const was = new Map(before.map((dn) => [dn.id, dn]));
  const is = new Map(after.map((dn) => [dn.id, dn]));
  for (const [id] of was) if (!is.has(id)) set(id, null);
  for (const [id, dn] of is) {
    const old = was.get(id);
    if (isEqual(old, dn)) continue;
    if (
      old &&
      shifted.has(dn.sheetId) &&
      isEqual(omit(old, 'range'), omit(dn, 'range'))
    )
      continue;
    const sheet = sheets.find((s) => s.id === dn.sheetId);
    if (sheet) set(id, storedName(dn, sheet));
  }
  return commands;
}

/** True when a batch can change the engine's names: a name, an order, or the tab list changed. */
export const movesNames = (batch: ChangeBatch): boolean =>
  batch.orders.length > 0 ||
  batch.maps.some((change) => change.type === 'names');

/** The names whose definition differs between two engine lists. */
export function changedNames(
  before: DefinedName[],
  after: DefinedName[],
): string[] {
  const was = new Map(before.map((dn) => [dn.id, dn]));
  const is = new Map(after.map((dn) => [dn.id, dn]));
  const out = new Set<string>();
  for (const [id, dn] of was) if (!isEqual(is.get(id), dn)) out.add(dn.name);
  for (const [id, dn] of is) if (!isEqual(was.get(id), dn)) out.add(dn.name);
  return [...out];
}

/** Formula cells of every loaded tab whose text names one of `names`, as a whole word. */
export function formulasNaming(ctx: Context, names: string[]): CellId[] {
  if (names.length === 0) return [];
  const words = names.map((name) => definedNamePattern(name));
  const out: CellId[] = [];
  const plain = <T>(value: T): T => (isDraft(value) ? current(value) : value);
  for (const sheet of ctx.luckysheetfile) {
    const data = plain(sheet.data);
    const rowIds = plain(sheet.rowIds);
    const colIds = plain(sheet.colIds);
    if (!data || !rowIds || !colIds) continue;
    data.forEach((row, r) =>
      row?.forEach((cell, c) => {
        const f = cell?.f;
        if (typeof f === 'string' && words.some((word) => word.test(f)))
          out.push({ tab: sheet.id as TabId, row: rowIds[r], col: colIds[c] });
      }),
    );
  }
  return out;
}
