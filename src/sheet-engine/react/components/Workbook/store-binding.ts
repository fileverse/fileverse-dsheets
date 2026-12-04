import { applyPatches, produce, type Patch } from 'immer';
import isEqual from 'lodash/isEqual';
import type { Context } from '@sheet-engine/core/context';
import type { DefinedName, Sheet } from '@sheet-engine/core/types';
import type { AxisIdPool } from '@sheet-engine/core/utils/axis-ids';
import type { CommentAnchorMove } from '@sheet-engine/core/settings';
import {
  applyRemoteCells,
  type RemoteCellChange,
} from '@sheet-engine/core/api/cell';
import type { SetContextOptions } from '../../context';
import {
  captureAnchors,
  restoreAnchors,
} from '../../../../sheet-binding/follow-ids';

/** One recipe's change to the sheets, as a store binding reads it. */
export type RecipeEdit = {
  before: Sheet[];
  after: Sheet[];
  patches: Patch[];
  options: SetContextOptions;
  /** Where the user was when the recipe ran, restored on undo and redo. */
  selection?: { sheetId: string; ranges: unknown[] };
  /** Cells the recipe moved, for the comment threads anchored to them. */
  anchorMoves?: CommentAnchorMove[];
  /** The workbook's named ranges before and after, when the recipe changed them. */
  names?: { before: DefinedName[]; after: DefinedName[] };
};

/**
 * Connects the Workbook to a sheet store. The Workbook records each recipe
 * into a reserved slot and flushes after commit; the binding writes the
 * store's changes back through `apply`, which runs a recipe with `fromStore`,
 * or as a recorded edit when `record` is set (a recalculation whose results
 * the store must get). Each recorded update takes the IDs of the rows and
 * columns it adds from its own `idPool`.
 */
export type StoreBinding = {
  reserve(): (edit: RecipeEdit) => void;
  idPool(): AxisIdPool;
  flush(): void;
  /** A recipe of the binding's threw where the Workbook ran it; the state was left as it was. */
  recipeFailed(error: unknown): void;
  /** A Workbook passes the same `apply` each time it connects; another `apply` is a new Workbook. */
  connect(
    apply: (recipe: (draft: Context) => void, record?: boolean) => void,
  ): () => void;
  undo(): void;
  redo(): void;
};

type Run = { base: Context; next: Context; patches: Patch[] };

function replay(base: Context, patches: Patch[]): Context | null {
  try {
    return applyPatches(base, patches);
  } catch {
    return null;
  }
}

/** A cell the run changed in place, by tab and by row and column ID, as it was before the run and after it. */
type ChangedCell = {
  tab: string;
  row: string;
  col: string;
  was: unknown;
  now: unknown;
};

/**
 * The cells a run changed where they stood: cell-depth patches whose row and
 * column IDs are the same before and after it. Whole rows and cells that
 * moved with an insert, delete or sort are left to the store's echo.
 */
function changedCells({ base, next, patches }: Run): ChangedCell[] {
  const out = new Map<string, ChangedCell>();
  for (const { path } of patches) {
    if (path[0] !== 'luckysheetfile' || path[2] !== 'data' || path.length < 5)
      continue;
    const [, i, , r, c] = path as [string, number, string, number, number];
    const was = base.luckysheetfile[i];
    const now = next.luckysheetfile[i];
    const row = was?.rowIds?.[r];
    const col = was?.colIds?.[c];
    if (
      !now?.id ||
      was.id !== now.id ||
      row === undefined ||
      col === undefined ||
      now.rowIds?.[r] !== row ||
      now.colIds?.[c] !== col
    )
      continue;
    out.set(`${now.id}:${row}:${col}`, {
      tab: now.id,
      row,
      col,
      was: was.data?.[r]?.[c] ?? null,
      now: now.data?.[r]?.[c] ?? null,
    });
  }
  return [...out.values()];
}

type Fields = Record<string, unknown>;

/** The fields that hold what a cell is: its value or formula, the number format and the shown text. */
const VALUE_FIELDS = ['v', 'm', 'ct', 'error', 'f'];

const fieldsOf = (cell: unknown): Fields =>
  cell && typeof cell === 'object' ? (cell as Fields) : {};

/**
 * What a cell holds: a formula's text, or a value as text. Not its number
 * format or shown text, which a format edit (turning '3' into 3) or an
 * evaluation changes.
 */
function contentOf(cell: unknown) {
  const { f, v } = fieldsOf(cell);
  if (typeof f === 'string' && f.length > 0) return { f };
  return { v: v == null ? null : String(v) };
}

const sameContent = (x: unknown, y: unknown) =>
  isEqual(contentOf(x), contentOf(y));

/**
 * The cell as it stands now (`have`) with the fields the run changed from
 * `was` to `now`. When the run changed what the cell holds, its value fields
 * go together; when it did not and the cell holds something else now (a
 * collaborator's text), they stay as they are, so a format or a recomputed
 * result does not bring back the old content. Null when no field is left.
 */
function mergedCell(have: unknown, was: unknown, now: unknown): Fields | null {
  const before = fieldsOf(was);
  const after = fieldsOf(now);
  const content = !sameContent(was, now);
  const theirs = !content && !sameContent(have, was);
  const out: Fields = { ...fieldsOf(have) };
  const keys = new Set([
    ...Object.keys(before),
    ...Object.keys(after),
    ...(content ? VALUE_FIELDS : []),
  ]);
  for (const key of keys) {
    const value = VALUE_FIELDS.includes(key);
    if (value && theirs) continue;
    if (!(value && content) && isEqual(before[key], after[key])) continue;
    if (after[key] === undefined) delete out[key];
    else out[key] = after[key];
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Writes the fields the run changed onto the cells where their rows and
 * columns are now (see `mergedCell`), through the engine's remote cell path
 * so formulas stay registered.
 */
function writeCells(draft: Context, cells: ChangedCell[]): void {
  const byTab = new Map<string, ChangedCell[]>();
  for (const cell of cells)
    byTab.set(cell.tab, [...(byTab.get(cell.tab) ?? []), cell]);
  for (const [tab, list] of byTab) {
    const sheet = draft.luckysheetfile.find((s) => s.id === tab);
    if (!sheet?.data || !sheet.rowIds || !sheet.colIds) continue;
    const rowAt = new Map(sheet.rowIds.map((id, i) => [id, i]));
    const colAt = new Map(sheet.colIds.map((id, i) => [id, i]));
    const writes: RemoteCellChange[] = [];
    for (const { row, col, was, now } of list) {
      const r = rowAt.get(row);
      const c = colAt.get(col);
      if (r === undefined || c === undefined || !sheet.data[r]) continue;
      const have = sheet.data[r][c] ?? null;
      const cell = mergedCell(have, was, now);
      if (!isEqual(cell, have)) writes.push({ r, c, v: cell });
    }
    if (writes.length > 0) applyRemoteCells(draft, writes, { id: tab });
  }
}

/** Adds the sheets the run added and removes the ones it removed, keeping one sheet. */
function followRunTabs(draft: Context, { base, next }: Run): void {
  const was = new Set(base.luckysheetfile.map((sheet) => sheet.id));
  const now = new Set(next.luckysheetfile.map((sheet) => sheet.id));
  const kept = draft.luckysheetfile.filter(
    (sheet) => now.has(sheet.id) || !was.has(sheet.id),
  );
  if (kept.length > 0 && kept.length < draft.luckysheetfile.length)
    draft.luckysheetfile = kept;
  next.luckysheetfile.forEach((sheet, i) => {
    if (
      was.has(sheet.id) ||
      draft.luckysheetfile.some((s) => s.id === sheet.id)
    )
      return;
    draft.luckysheetfile.splice(
      Math.min(i, draft.luckysheetfile.length),
      0,
      sheet,
    );
  });
}

const POSITIONS = new Set(['luckysheet_select_save', 'luckysheetCellUpdate']);

/**
 * A later run on sheets that changed under it: the patches outside the
 * sheets, the tabs the run added or removed, and the cells it changed, by
 * ID. The selection and the open editor it left are put on the rows and
 * columns they were on.
 */
function rerun(base: Context, run: Run): Context {
  const outside = run.patches.filter((p) => p.path[0] !== 'luckysheetfile');
  try {
    return produce(replay(base, outside) ?? base, (draft) => {
      followRunTabs(draft, run);
      writeCells(draft, changedCells(run));
      if (outside.some((p) => POSITIONS.has(String(p.path[0]))))
        restoreAnchors(draft, captureAnchors(run.next));
    });
  } catch {
    return replay(base, outside) ?? base;
  }
}

/** The shown sheet's config as the context's own, as switching to the tab would set it. */
function withShownConfig(ctx: Context): Context {
  const shown = ctx.luckysheetfile.find((s) => s.id === ctx.currentSheetId);
  const config = shown?.config ?? {};
  if (!shown || ctx.config === config || isEqual(ctx.config, config))
    return ctx;
  return produce(ctx, (draft) => {
    draft.config = config;
  });
}

/**
 * The state updater of a recorded recipe. React may run an updater again
 * (StrictMode, or rebasing updates of different priority), and engine recipes
 * read live input such as the cell editor, so a later run can differ from the
 * recorded one the store got. Later runs replay the first run instead: all
 * of it when the sheets under it are the same, else what lands on the
 * sheets by ID (see `rerun`), the rest coming back with the store's echo of
 * the edit. Either way the shown config follows the shown sheet. A run that
 * throws records an edit that changes nothing before the error goes on, so
 * later edits are not held behind its slot.
 */
export function recordedUpdater(
  run: (base: Context) => readonly [Context, Patch[], ...unknown[]],
  record: (base: Context, next: Context, patches: Patch[]) => void,
): (base: Context) => Context {
  let first: Run | null = null;
  return (base) => {
    if (first)
      return withShownConfig(
        (base.luckysheetfile === first.base.luckysheetfile &&
          replay(base, first.patches)) ||
          rerun(base, first),
      );
    let ran: readonly [Context, Patch[], ...unknown[]];
    try {
      ran = run(base);
    } catch (error) {
      record(base, base, []);
      throw error;
    }
    const [next, patches] = ran;
    first = { base, next, patches };
    record(base, next, patches);
    return next;
  };
}
