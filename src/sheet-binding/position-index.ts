import { isDraft, original } from 'immer';
import type { Axis, FormulaResolver, TabId } from '../sheet-store';
import type { Sheet } from '../sheet-engine/core/types';

type Indexed = { ids: string[]; at: Map<string, number> };
type TabOrder = Record<Axis, Indexed>;

const cache = new WeakMap<string[], Map<string, number>>();

/** The list itself when read inside a recipe; ID lists are replaced whole, never changed in place. */
const plain = (ids: string[]): string[] =>
  isDraft(ids) ? (original(ids) as string[]) : ids;

const indexed = (ids: string[]): Indexed => {
  let at = cache.get(ids);
  if (!at) {
    at = new Map(ids.map((id, i) => [id, i]));
    cache.set(ids, at);
  }
  return { ids, at };
};

/** Row and column orders of every tab, by position and by ID. */
export class PositionIndex {
  private tabs = new Map<TabId, TabOrder>();

  /** The orders the sheets carry in `rowIds` and `colIds`; the maps are cached per list. */
  static fromSheets(sheets: Sheet[]): PositionIndex {
    const index = new PositionIndex();
    for (const sheet of sheets) {
      if (typeof sheet.id !== 'string' || !sheet.rowIds || !sheet.colIds)
        continue;
      index.tabs.set(sheet.id, {
        rows: indexed(plain(sheet.rowIds)),
        cols: indexed(plain(sheet.colIds)),
      });
    }
    return index;
  }

  setOrder(tab: TabId, axis: Axis, ids: string[]): void {
    const order = this.tabs.get(tab) ?? {
      rows: indexed([]),
      cols: indexed([]),
    };
    order[axis] = indexed([...ids]);
    this.tabs.set(tab, order);
  }

  removeTab(tab: TabId): void {
    this.tabs.delete(tab);
  }

  ids(tab: TabId, axis: Axis): readonly string[] {
    return this.tabs.get(tab)?.[axis].ids ?? [];
  }

  idAt(tab: TabId, axis: Axis, index: number): string | null {
    return this.tabs.get(tab)?.[axis].ids[index] ?? null;
  }

  indexOf(tab: TabId, axis: Axis, id: string): number {
    return this.tabs.get(tab)?.[axis].at.get(id) ?? -1;
  }

  /** A formula resolver over these orders and the given tab names, in tab order. */
  resolver(tabNames: Array<{ id: TabId; name: string }>): FormulaResolver {
    return {
      tabIdByName: (name) => tabNames.find((t) => t.name === name)?.id ?? null,
      tabNameById: (id) => tabNames.find((t) => t.id === id)?.name ?? null,
      tabNames: () => tabNames.map((t) => t.name),
      idAt: (tab, axis, index) => this.idAt(tab, axis, index),
      indexOf: (tab, axis, id) => this.indexOf(tab, axis, id),
    };
  }
}
