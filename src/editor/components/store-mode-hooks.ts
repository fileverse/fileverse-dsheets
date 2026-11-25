import type { Hooks } from '@sheet-engine/core/settings';

/**
 * Hooks that do not write the v1 sheet, kept in store mode. `afterUpdateCell`
 * runs without its v1 persistence: its follow-up writes (network results,
 * data blocks, value types) go through the Workbook API.
 */
export const STORE_MODE_HOOKS = [
  'afterActivateSheet',
  'onLocalCellEdit',
  'onCopySheetLink',
  'afterSelectionChange',
  'afterUpdateCell',
] as const;

export function hooksForMode(storeMode: boolean, hooks: Hooks): Hooks {
  if (!storeMode) return hooks;
  const kept: Hooks = {};
  for (const name of STORE_MODE_HOOKS)
    Object.assign(kept, { [name]: hooks[name] });
  return kept;
}
