/** Transaction origins the store writes with. */
export const STORE_ORIGINS = {
  local: 'sheet-store',
  results: 'sheet-store-results',
  cleanup: 'sheet-store-cleanup',
  compaction: 'sheet-store-compaction',
  init: 'sheet-store-init',
  migration: 'sheet-store-migration',
  inbox: 'sheet-store-inbox',
  anchors: 'sheet-store-anchors',
  entries: 'sheet-store-entries',
} as const;

/** Store origins that are not a user edit (for the editor layer's change signal). */
export const NON_USER_STORE_ORIGINS: ReadonlySet<string> = new Set([
  STORE_ORIGINS.results,
  STORE_ORIGINS.cleanup,
  STORE_ORIGINS.compaction,
  STORE_ORIGINS.init,
  STORE_ORIGINS.migration,
  STORE_ORIGINS.inbox,
]);
