import type { EndsUpdate } from '../ranges';
import type {
  Axis,
  CellContent,
  RefToken,
  StoredFormula,
  TabId,
} from '../types';

const endKey = (tab: TabId, axis: Axis, id: string) => `${tab}|${axis}|${id}`;
const cellRef = (tab: TabId, key: string) => `${tab}|${key}`;

function endsOf(fx: StoredFormula, formulaTab: TabId): string[] {
  const out: string[] = [];
  for (const ref of fx.refs) {
    if (ref.t === 'ref-error') continue;
    const tab = ref.tab ?? formulaTab;
    const add = (axis: Axis, p: string | number) => {
      if (typeof p === 'string') out.push(endKey(tab, axis, p));
    };
    if (ref.t === 'cell') {
      add('rows', ref.r);
      add('cols', ref.c);
      continue;
    }
    if (ref.t === 'range' || ref.t === 'rows') {
      add('rows', ref.r1);
      add('rows', ref.r2);
    }
    if (ref.t === 'range' || ref.t === 'cols') {
      add('cols', ref.c1);
      add('cols', ref.c2);
    }
  }
  return out;
}

/** Which formula cells have a range that ends on, or a cell reference to, a given row or column, across all tabs. */
export class RangeEndIndex {
  private byEnd = new Map<string, Set<string>>();
  private byCell = new Map<string, string[]>();

  set(formulaTab: TabId, key: string, content: CellContent | undefined) {
    const id = cellRef(formulaTab, key);
    for (const end of this.byCell.get(id) ?? [])
      this.byEnd.get(end)?.delete(id);
    this.byCell.delete(id);
    const fx = content?.fx;
    if (!fx) return;
    const ends = endsOf(fx, formulaTab);
    if (ends.length === 0) return;
    this.byCell.set(id, ends);
    for (const end of ends) {
      if (!this.byEnd.has(end)) this.byEnd.set(end, new Set());
      this.byEnd.get(end)!.add(id);
    }
  }

  cellsEndingOn(
    tab: TabId,
    axis: Axis,
    ids: Iterable<string>,
  ): Array<{ tab: TabId; key: string }> {
    const found = new Set<string>();
    for (const id of ids)
      this.byEnd.get(endKey(tab, axis, id))?.forEach((c) => found.add(c));
    return [...found].map((c) => {
      const bar = c.indexOf('|');
      return { tab: c.slice(0, bar), key: c.slice(bar + 1) };
    });
  }
}

/**
 * The formula after the range ends on one axis of `tab` are updated, as a
 * delete or a sort does, and with `cells` its cell references too, as one-row
 * ranges. A range whose update is null becomes #REF!. Undefined when nothing
 * changes.
 */
export function updateFormula(
  fx: StoredFormula,
  formulaTab: TabId,
  tab: TabId,
  axis: Axis,
  update: EndsUpdate,
  cells = false,
): StoredFormula | undefined {
  let changed = false;
  const refs = fx.refs.map((ref): RefToken => {
    if (ref.t === 'ref-error' || (ref.tab ?? formulaTab) !== tab) return ref;
    if (ref.t === 'cell') {
      if (!cells) return ref;
      const point = axis === 'rows' ? ref.r : ref.c;
      const ends = update(point, point);
      if (!ends) return ref;
      changed = true;
      return axis === 'rows' ? { ...ref, r: ends.a } : { ...ref, c: ends.a };
    }
    if (axis === 'rows' && (ref.t === 'range' || ref.t === 'rows')) {
      const ends = update(ref.r1, ref.r2);
      if (ends === undefined) return ref;
      changed = true;
      return ends === null
        ? { t: 'ref-error' }
        : { ...ref, r1: ends.a, r2: ends.b };
    }
    if (axis === 'cols' && (ref.t === 'range' || ref.t === 'cols')) {
      const ends = update(ref.c1, ref.c2);
      if (ends === undefined) return ref;
      changed = true;
      return ends === null
        ? { t: 'ref-error' }
        : { ...ref, c1: ends.a, c2: ends.b };
    }
    return ref;
  });
  return changed ? { s: fx.s, refs } : undefined;
}
