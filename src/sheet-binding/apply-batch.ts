import isEqual from 'lodash/isEqual';
import type {
  CellContent,
  CellResult,
  ChangeBatch,
  TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import {
  applyRemoteCells,
  type RemoteCellChange,
} from '../sheet-engine/core/api/cell';
import {
  engineParts,
  joinParts,
  keepType,
  toEngineContent,
  withDerived,
} from './engine-cell';
import { PositionIndex } from './position-index';
import { TabFormats, type RangeBook } from './range-sync';
import { tabNamesOf } from './translate';

type CellUpdate = {
  content?: CellContent | null;
  result?: CellResult | null;
  format?: Record<string, unknown>;
};

export type CellId = { tab: TabId; row: string; col: string };

const CELL_MAPS = new Set(['cells', 'results', 'format']);

function updatesOf(batch: ChangeBatch): Map<TabId, Map<string, CellUpdate>> {
  const byTab = new Map<TabId, Map<string, CellUpdate>>();
  for (const change of batch.maps) {
    if (change.tab === null || !CELL_MAPS.has(change.type)) continue;
    const cells = byTab.get(change.tab) ?? new Map<string, CellUpdate>();
    byTab.set(change.tab, cells);
    const at = (key: string) => {
      const update = cells.get(key) ?? {};
      cells.set(key, update);
      return update;
    };
    const write = (key: string, value: unknown) => {
      if (change.type === 'format') {
        const split = key.lastIndexOf(':');
        const update = at(key.slice(0, split));
        update.format = { ...update.format, [key.slice(split + 1)]: value };
      } else if (change.type === 'cells') {
        at(key).content = value as CellContent | null;
      } else {
        at(key).result = value as CellResult | null;
      }
    };
    for (const [key, value] of Object.entries(change.set)) write(key, value);
    for (const key of change.deleted) write(key, null);
  }
  return byTab;
}

/** The cells whose content a batch changes. */
export function contentChanges(batch: ChangeBatch): CellId[] {
  const out: CellId[] = [];
  for (const [tab, cells] of updatesOf(batch))
    for (const [key, update] of cells) {
      if (update.content === undefined) continue;
      const [row, col] = key.split(':');
      out.push({ tab, row, col });
    }
  return out;
}

/**
 * Writes the cell, result and format changes of a store batch into the
 * engine at the positions its sheets' ID lists give, through the engine's remote cell path so formulas are registered
 * and dropped. A cell's own style key that is removed falls back to the
 * winning format range, as the store resolves it. Cells that already match
 * are left alone; a new result drops the error shown for the old one. A cell
 * the engine refuses goes to `onSkip` with its tab.
 */
export function applyCellChanges(
  ctx: Context,
  batch: ChangeBatch,
  book: RangeBook,
  onSkip?: (tab: TabId, error: unknown) => void,
): void {
  const index = PositionIndex.fromSheets(ctx.luckysheetfile);
  const resolver = index.resolver(tabNamesOf(ctx.luckysheetfile));
  for (const [tab, cells] of updatesOf(batch)) {
    const data = ctx.luckysheetfile.find((s) => s.id === tab)?.data;
    if (!data) continue;
    const formats = new TabFormats(book, tab, index);
    const writes: RemoteCellChange[] = [];
    for (const [key, update] of cells) {
      const [row, col] = key.split(':');
      const r = index.indexOf(tab, 'rows', row);
      const c = index.indexOf(tab, 'cols', col);
      if (r < 0 || c < 0 || !data[r]) continue;
      const current = data[r][c];
      const parts = engineParts(current);
      if (update.content !== undefined)
        parts.content = keepType(
          update.content
            ? toEngineContent(update.content, tab, resolver)
            : null,
          parts.content,
        );
      if (update.result !== undefined) parts.result = update.result;
      for (const [prop, value] of Object.entries(update.format ?? {})) {
        const shown = value ?? formats.rangeValue(r, c, prop);
        if (shown === undefined || shown === null) delete parts.format[prop];
        else parts.format[prop] = shown as never;
      }
      const joined = joinParts(parts);
      if (isEqual(joined, joinParts(engineParts(current)))) continue;
      writes.push({
        r,
        c,
        v: withDerived(
          current,
          joined,
          update.content !== undefined || update.result !== undefined,
        ),
      });
    }
    if (writes.length > 0)
      applyRemoteCells(ctx, writes, { id: tab }, (_cell, error) =>
        onSkip?.(tab, error),
      );
  }
}
