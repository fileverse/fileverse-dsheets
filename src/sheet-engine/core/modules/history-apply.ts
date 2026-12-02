import { applyPatches, produce, type Patch } from 'immer';
import type { Context } from '../context';
import { setActiveDraftContext } from '../utils/active-draft-context';
import { restartFormulaJob } from './formula-job-remap';
import {
  planHistoryPatches,
  reregisterRestoredFormulas,
} from './history-calc-chain';

/**
 * Apply undo/redo patches without restoring `calcChain` from them (A4): the
 * restored cells are re-registered from their own formulas instead, so a
 * collaborator's chain entries survive. A background formula job pending at
 * the time is restarted, since its cells may have moved (TEC-3426).
 */
export function applyHistoryPatches(ctx: Context, patches: Patch[]): Context {
  const plan = planHistoryPatches(patches);
  const applied = applyPatches(ctx, plan.patches);
  const { restored } = plan;
  if (!restored?.length && !applied.formulaAsyncEval) return applied;
  return produce(applied, (draft: Context) => {
    setActiveDraftContext(draft);
    try {
      if (restored?.length) reregisterRestoredFormulas(draft, restored);
      restartFormulaJob(draft);
    } finally {
      setActiveDraftContext(null);
    }
  });
}
