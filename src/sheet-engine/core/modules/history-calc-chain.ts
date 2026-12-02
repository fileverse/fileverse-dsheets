import produce, { type Patch } from 'immer';
import type { Context } from '../context';
import { delFunctionGroupBatch, insertUpdateFunctionGroup } from './formula';

/**
 * Undo and redo apply Immer patches that address `calcChain` by array index.
 * After a collaborator's formula list has replaced the sheet's chain (A4),
 * those indexes point into a different array, so replaying them can truncate
 * it and drop the collaborator's formulas; the calcChain hook would then
 * delete those entries from Yjs for everyone.
 *
 * So history never restores `calcChain` from patches. The cells it restores
 * are re-registered from their own `f` instead (`reregisterRestoredFormulas`).
 */

export type RestoredCell = { sheetIndex: number; r: number; c: number | null };

const isCalcChainPatch = (p: Patch) =>
  p.path[0] === 'luckysheetfile' &&
  typeof p.path[1] === 'number' &&
  p.path[2] === 'calcChain';

/** Patches that replace a whole sheet or a whole grid: cells can't be listed. */
const isCoarsePatch = (p: Patch) =>
  p.path[0] === 'luckysheetfile' &&
  (p.path.length <= 2 || (p.path[2] === 'data' && p.path.length <= 3));

/**
 * `patches` without the calcChain ones, and the cells whose formulas must be
 * re-registered afterwards. When a patch replaces a whole sheet or grid the
 * cells can't be listed, so history is left as it was (`restored` is null).
 */
export function planHistoryPatches(patches: Patch[]): {
  patches: Patch[];
  restored: RestoredCell[] | null;
} {
  if (!patches.some(isCalcChainPatch)) return { patches, restored: [] };
  if (patches.some(isCoarsePatch)) return { patches, restored: null };

  const restored = new Map<string, RestoredCell>();
  patches.forEach((p) => {
    if (p.path[0] !== 'luckysheetfile' || p.path[2] !== 'data') return;
    const [, sheetIndex, , r, c] = p.path;
    if (typeof sheetIndex !== 'number' || typeof r !== 'number') return;
    const cell = { sheetIndex, r, c: typeof c === 'number' ? c : null };
    restored.set(`${sheetIndex}_${r}_${cell.c}`, cell);
  });
  return {
    patches: patches.filter((p) => !isCalcChainPatch(p)),
    restored: [...restored.values()],
  };
}

/**
 * Register the restored cells that hold a formula and drop the ones that no
 * longer do. Run on a draft after the patches were applied. The graph is left
 * incomplete: restored formulas are not evaluated.
 *
 * A row-level patch lists every cell of the row, so most restored cells are
 * unchanged. The chain is read once into a set; only a formula missing from it
 * is added and only an entry whose cell lost its formula is removed (in one
 * batch). Calling insertUpdateFunctionGroup / delFunctionGroup per cell
 * scanned the chain each time: 6.8 s for 1,000 formulas on 1,000 rows.
 */
export function reregisterRestoredFormulas(
  ctx: Context,
  restored: RestoredCell[],
) {
  const bySheet = new Map<number, RestoredCell[]>();
  restored.forEach((cell) => {
    const list = bySheet.get(cell.sheetIndex);
    if (list) list.push(cell);
    else bySheet.set(cell.sheetIndex, [cell]);
  });

  bySheet.forEach((cells, sheetIndex) => {
    const sheet = ctx.luckysheetfile[sheetIndex];
    const id = sheet?.id;
    if (!id || !sheet.data) return;

    const inChain = new Set<string>();
    (sheet.calcChain ?? []).forEach((calc) => {
      if (calc.id === id) inChain.add(`${calc.r}_${calc.c}_${id}`);
    });

    const toDelete: { r: number; c: number }[] = [];
    cells.forEach(({ r, c }) => {
      const row = sheet.data?.[r];
      if (!row) return;
      const columns = c == null ? row.map((_cell, i) => i) : [c];
      columns.forEach((col) => {
        const key = `${r}_${col}_${id}`;
        if (row[col]?.f != null) {
          if (inChain.has(key)) return;
          insertUpdateFunctionGroup(ctx, r, col, id, inChain);
          inChain.add(key);
        } else if (inChain.has(key)) {
          toDelete.push({ r, c: col });
          inChain.delete(key);
        }
      });
    });
    // The grid shrank (undo of an insert): an entry that shifted into a removed
    // row or column is outside it, and no restored cell names it.
    const rows = sheet.data.length;
    const columns = sheet.data[0]?.length ?? 0;
    (sheet.calcChain ?? []).forEach((calc) => {
      if (calc.id !== id) return;
      if (calc.r >= rows || calc.c >= columns) {
        toDelete.push({ r: calc.r, c: calc.c });
      }
    });
    delFunctionGroupBatch(ctx, id, toDelete);
  });
}

/**
 * Undo and redo patches of one cell's properties (`data[r][c].v`) throw when a
 * collaborator has since cleared that cell: the cell is null and the patch has
 * nothing to write into, so the state update fails and the workbook unmounts
 * (TEC-3426). Gives each such cell an empty object first, so the patch writes
 * the properties it recorded. Mutates `ctx`: call it on an Immer draft, with
 * the patches `dropOutOfRangeCellPatches` kept.
 */
export function ensureCellsForDataPatches(ctx: Context, patches: Patch[]) {
  patches.forEach((p) => {
    const { path } = p;
    if (path[0] !== 'luckysheetfile' || path[2] !== 'data' || path.length < 6)
      return;
    const [, sheetIndex, , r, c] = path;
    if (typeof sheetIndex !== 'number') return;
    if (typeof r !== 'number' || typeof c !== 'number') return;
    const row = ctx.luckysheetfile?.[sheetIndex]?.data?.[r];
    // Never grow a row: past its end the column is gone, or an earlier patch
    // of the same step appends the cell.
    if (!row || c >= row.length) return;
    if (row[c] == null) row[c] = {};
    // A property that holds an object (`ct`) and is itself missing.
    let node = row[c] as unknown as Record<string | number, unknown>;
    for (let i = 5; i < path.length - 1; i += 1) {
      const key = path[i];
      if (node[key] == null)
        node[key] = typeof path[i + 1] === 'number' ? [] : {};
      node = node[key] as Record<string | number, unknown>;
    }
  });
}

/** Row lengths of a grid; a missing row has no length. */
const rowLengths = (data: unknown): (number | undefined)[] | null =>
  Array.isArray(data) ? data.map((row) => row?.length) : null;

/**
 * Returns `patches` without the cell-level patches (`data[r][c]...`) whose row
 * or column no longer exists, which happens when a collaborator's delete made
 * the sheet shorter or narrower than the recorded cell. Applying such a patch
 * throws (no row, or no cell to write a property into) or writes a cell past
 * the end of the row. A `length` patch that would now grow the grid or a row
 * is dropped too. The patches of one step build on each other (undoing a
 * two-column delete appends two cells in turn), so each is checked against
 * the grid as the patches kept before it leave it. Whole-row patches and
 * patches on a sheet without `data` are kept. Does not mutate `ctx`; call it
 * after the sheet has been hydrated.
 */
export function dropOutOfRangeCellPatches(
  ctx: Context,
  patches: Patch[],
): Patch[] {
  const grids = new Map<number, (number | undefined)[] | null>();
  const gridOf = (sheetIndex: number) => {
    if (!grids.has(sheetIndex)) {
      grids.set(sheetIndex, rowLengths(ctx.luckysheetfile?.[sheetIndex]?.data));
    }
    return grids.get(sheetIndex);
  };

  return patches.filter((p) => {
    const { path, op } = p;
    if (path[0] !== 'luckysheetfile') return true;
    const [, sheetIndex, field, r, c] = path;
    if (typeof sheetIndex !== 'number') return true;
    if (path.length === 2) {
      grids.set(sheetIndex, rowLengths(p.value?.data));
      return true;
    }
    if (field !== 'data') return true;
    if (path.length === 3) {
      grids.set(sheetIndex, rowLengths(p.value));
      return true;
    }
    const grid = gridOf(sheetIndex);
    if (!grid) return true;

    if (path.length === 4) {
      if (r === 'length') {
        // Recorded as a shrink. On a grid already shorter than that, applying
        // it would grow the array and leave empty slots.
        if (p.value > grid.length) return false;
        grid.length = p.value;
      } else if (typeof r === 'number') {
        if (op === 'add') grid.splice(r, 0, p.value?.length);
        else if (op === 'remove') grid.splice(r, 1);
        else grid[r] = p.value?.length;
      }
      return true;
    }

    if (typeof r !== 'number') return true;
    const width = grid[r];
    if (width === undefined) return false;
    if (c === 'length') {
      if (p.value > width) return false;
      grid[r] = p.value;
      return true;
    }
    if (typeof c !== 'number') return true;
    // A property needs its cell; only a whole cell can be added at the end.
    if (path.length > 5 || op === 'replace') return c < width;
    if (op === 'add') {
      if (c > width) return false;
      grid[r] = width + 1;
      return true;
    }
    if (c >= width) return false;
    grid[r] = width - 1;
    return true;
  });
}

/**
 * Readies one undo or redo step for a grid a collaborator may have changed:
 * drops the patches that no longer fit, then fills in the cells the rest write
 * properties into. Call it after the sheets have been hydrated; apply the
 * returned patches to the returned context.
 */
export function fitHistoryPatches(
  ctx: Context,
  patches: Patch[],
): { ctx: Context; patches: Patch[] } {
  const kept = dropOutOfRangeCellPatches(ctx, patches);
  return {
    ctx: produce(ctx, (draft: Context) => {
      ensureCellsForDataPatches(draft, kept);
    }),
    patches: kept,
  };
}
