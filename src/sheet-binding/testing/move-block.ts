import { onCellsMoveEnd } from '../../sheet-engine/core/modules/moveCells';
import type { Context } from '../../sheet-engine/core/context';
import type { GlobalCache } from '../../sheet-engine/core/types';

const ROW = 20;
const COL = 100;

export type Block = { row: [number, number]; column: [number, number] };

/** The engine's drag of a selected block, released with the block's top-left cell over `to`. */
export const moveBlock =
  (from: Block, to: [number, number]) => (d: Context) => {
    const sheet = d.luckysheetfile.find((s) => s.id === d.currentSheetId)!;
    d.toolbarHeight = 0;
    d.calculatebarHeight = 0;
    d.visibledatarow = sheet.data!.map((_, i) => (i + 1) * ROW);
    d.visibledatacolumn = sheet.data![0].map((_, i) => (i + 1) * COL);
    d.luckysheet_select_save = [
      {
        ...from,
        row_focus: from.row[0],
        column_focus: from.column[0],
      } as never,
    ];
    d.luckysheet_cell_selected_move = true;
    d.luckysheet_cell_selected_move_index = [from.row[0], from.column[0]];
    const event = {
      pageX: d.rowHeaderWidth + to[1] * COL + COL / 2,
      pageY: d.columnHeaderHeight + to[0] * ROW + ROW / 2,
    } as MouseEvent;
    const container = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 1e6,
        height: 1e6,
      }),
      querySelector: () => null,
      ownerDocument: { querySelector: () => null },
    } as unknown as HTMLDivElement;
    const scroll = { scrollLeft: 0, scrollTop: 0 } as HTMLDivElement;
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { getElementById: () => null, querySelector: () => null };
    try {
      onCellsMoveEnd(d, {} as GlobalCache, event, scroll, scroll, container);
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  };
