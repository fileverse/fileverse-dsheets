/* eslint-disable @typescript-eslint/no-explicit-any */
import { enablePatches, produceWithPatches, type Patch } from 'immer';
import { defaultContext, type Context } from '../../sheet-engine/core/context';
import { loadLocale } from '../../sheet-engine/core/locale';
import { groupValuesRefresh } from '../../sheet-engine/core/modules/formula';
import { filterPatch } from '../../sheet-engine/core/utils/patch';

enablePatches();

export type SheetSpec = { id: string; rows?: number; cols?: number };

/** Loads the English locale the engine's number formatting reads; await it before any recipe. */
export const loadEngineLocale = () => loadLocale('en');

/** A plain engine context with the given sheets, the first one active. */
export function makeEngineContext(
  sheets: SheetSpec[] = [{ id: 's1' }],
): Context {
  const ctx = defaultContext({
    globalCache: { undoList: [], redoList: [] } as any,
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = sheets.map((s, order) => ({
    id: s.id,
    name: s.id,
    order,
    status: order === 0 ? 1 : 0,
    row: s.rows ?? 10,
    column: s.cols ?? 5,
    data: Array.from({ length: s.rows ?? 10 }, () =>
      Array(s.cols ?? 5).fill(null),
    ),
    config: {},
    calcChain: [],
  })) as any;
  ctx.currentSheetId = sheets[0].id;
  ctx.hooks = {} as any;
  return ctx;
}

/** Runs a recipe the way `setContextWithProduce` does, with every patch. */
export function produceRecipe(
  ctx: Context,
  recipe: (draft: Context) => void,
): [Context, Patch[]] {
  const [next, patches] = produceWithPatches(ctx, (draft) => {
    recipe(draft as Context);
    if ((draft as Context).groupValuesRefreshData.length > 0)
      groupValuesRefresh(draft as Context);
  });
  return [next as Context, patches];
}

/** Runs a recipe the way `setContextWithProduce` does and returns the recorded patches. */
export function runRecipe(
  ctx: Context,
  recipe: (draft: Context) => void,
): { ctx: Context; patches: Patch[] } {
  const [next, patches] = produceRecipe(ctx, recipe);
  return { ctx: next, patches: filterPatch(patches) };
}
