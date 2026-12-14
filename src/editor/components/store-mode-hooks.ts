import type { Hooks } from '@sheet-engine/core/settings';
import type { Sheet } from '@sheet-engine/core/types';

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
  'afterAddSheet',
] as const;

export function hooksForMode(storeMode: boolean, hooks: Hooks): Hooks {
  if (!storeMode) return hooks;
  const kept: Hooks = {};
  for (const name of STORE_MODE_HOOKS)
    Object.assign(kept, { [name]: hooks[name] });
  return kept;
}

type TabActivator = { activateSheet(options: { id: string }): void };

/**
 * Shows a tab this editor added or copied. The v1 sheet does this where it
 * saves the new tab, which store mode never runs. It waits for the recipe
 * adding the tab to finish.
 */
export function activateAddedTab(editorRef: { current: TabActivator | null }) {
  return (sheet: Sheet): void => {
    const { id } = sheet;
    if (!id) return;
    setTimeout(() => editorRef.current?.activateSheet({ id }), 0);
  };
}
