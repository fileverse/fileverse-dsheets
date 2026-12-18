import type { Snapshot } from './types';

export const unmarked = (snap: Snapshot): Snapshot => ({
  ...snap,
  tabs: snap.tabs.map((t) => ({
    ...t,
    cells: Object.fromEntries(
      Object.entries(t.cells).flatMap(([ref, cell]) => {
        if (!cell.style?.includes('"ps"')) return [[ref, cell]];
        const style = JSON.parse(cell.style) as Record<string, string>;
        delete style.ps;
        const rest = Object.keys(style).length
          ? JSON.stringify(style)
          : undefined;
        const plainCell = {
          text: cell.text,
          formula: cell.formula,
          value: cell.value,
        };
        if (
          !rest &&
          plainCell.text == null &&
          plainCell.formula == null &&
          plainCell.value == null
        )
          return [];
        return [[ref, rest ? { ...plainCell, style: rest } : plainCell]];
      }),
    ),
  })),
});
