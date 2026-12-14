import type {
  FormulaResolver,
  JsonObject,
  TabChunk,
  TabId,
} from '../sheet-store';
import type { Sheet } from '../sheet-engine/core/types';
import {
  engineParts,
  isFormula,
  joinParts,
  toEngineContent,
} from './engine-cell';
import { engineAxisConfig } from './axis-props';
import type { PositionIndex } from './position-index';
import { TabFormats, type RangeBook } from './range-sync';

export type TabInfo = {
  id: TabId;
  name: string;
  order: number;
  active: boolean;
};

/** Records a tab's row and column orders and its range entries from its chunks. */
export function indexTab(
  chunks: TabChunk[],
  index: PositionIndex,
  book: RangeBook,
): void {
  const first = chunks.find((chunk) => chunk.first);
  if (!first?.rows || !first.cols)
    throw new Error('sheet-binding: no first chunk');
  index.setOrder(first.tab, 'rows', first.rows);
  index.setOrder(first.tab, 'cols', first.cols);
  book.load(
    first.tab,
    Object.assign({}, ...chunks.map((chunk) => chunk.ranges ?? {})),
  );
}

/**
 * An engine sheet with a dense grid, built from the chunks `readTab` gave for
 * one tab. Cell styles are resolved the store's way (own keys over format
 * ranges); the ranges themselves go to `config` for the engine's own edits.
 */
export function buildSheet(
  info: TabInfo,
  chunks: TabChunk[],
  index: PositionIndex,
  resolver: FormulaResolver,
  book: RangeBook,
): Sheet {
  const rows = index.ids(info.id, 'rows').length;
  const cols = index.ids(info.id, 'cols').length;
  const formats = new TabFormats(book, info.id, index);
  const data: Sheet['data'] = Array.from({ length: rows }, () =>
    Array(cols).fill(null),
  );
  const calcChain: Array<{ r: number; c: number; id: TabId }> = [];
  for (const chunk of chunks) {
    for (const cell of chunk.cells) {
      const r = index.indexOf(info.id, 'rows', cell.row);
      const c = index.indexOf(info.id, 'cols', cell.col);
      if (r < 0 || c < 0) continue;
      const content = cell.content
        ? toEngineContent(cell.content, info.id, resolver)
        : null;
      data[r][c] = joinParts({
        content: content && engineParts(content).content,
        result: cell.result ?? null,
        format: formats.resolve(r, c, (cell.format ?? {}) as JsonObject),
      }) as never;
      if (isFormula(content)) calcChain.push({ r, c, id: info.id });
    }
  }
  for (const rect of formats.rects)
    for (let r = rect.r[0]; r <= rect.r[1]; r += 1)
      for (let c = rect.c[0]; c <= rect.c[1]; c += 1) {
        if (data[r][c] != null) continue;
        data[r][c] = joinParts({
          content: null,
          result: null,
          format: formats.resolve(r, c, {}),
        }) as never;
      }
  return {
    id: info.id,
    name: info.name,
    order: info.order,
    status: info.active ? 1 : 0,
    row: rows,
    column: cols,
    rowIds: index.ids(info.id, 'rows') as string[],
    colIds: index.ids(info.id, 'cols') as string[],
    data,
    config: {
      ...book.engineLists(info.id, index),
      ...engineAxisConfig(
        {
          rows: Object.assign({}, ...chunks.map((c) => c.rowProps ?? {})),
          cols: Object.assign({}, ...chunks.map((c) => c.colProps ?? {})),
        },
        {
          rows: index.ids(info.id, 'rows') as string[],
          cols: index.ids(info.id, 'cols') as string[],
        },
      ),
    },
    calcChain,
  } as Sheet;
}
