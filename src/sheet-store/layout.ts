import type * as Y from 'yjs';
import type { TabId, TabMapName, WorkbookMapName } from './types';

export const WORKBOOK_MAPS: readonly WorkbookMapName[] = [
  'meta',
  'tabs',
  'deletedTabs',
  'names',
  'commentAnchors',
  'removed',
];
export const WORKBOOK_ARRAYS = ['tabOrder'] as const;

export const TAB_MAPS: readonly TabMapName[] = [
  'cells',
  'results',
  'format',
  'links',
  'rowProps',
  'colProps',
  'ranges',
  'merges',
  'dv',
  'cf',
  'entries',
  'props',
  'deletedRows',
  'deletedCols',
];
export const TAB_ARRAYS = ['rows', 'cols'] as const;

export const FORMAT_KEY = 'format';
export const STORE_FORMAT = 2;

/** Meta key under which a v1 migration records the clock range of its own writes. */
export const migratedByKey = (client: number) => `v1MigratedBy:${client}`;

/** Meta key under which a sheet created with fixed IDs records the clock range of its own writes. */
export const seededByKey = (client: number) => `seededBy:${client}`;
export const isSeedKey = (key: string) => key.startsWith('seededBy:');

/** The ID of the tab a new sheet is created with, the same on every device. */
export const SEED_TAB_ID = 'tfirst';

/**
 * That tab's name while none is stored. The seed stores no name: one device's
 * copy of it would compete with another device's rename, and could win.
 */
export const SEED_TAB_NAME = 'Sheet1';

function inRecordedRange(
  meta: Y.Map<unknown>,
  key: string,
  clock: number,
): boolean {
  const range = meta.get(key);
  return (
    Array.isArray(range) &&
    clock >= (range[0] as number) &&
    clock < (range[1] as number)
  );
}

/** Whether the Yjs clock `clock` of `client` falls inside that client's migration writes. */
export const writtenByMigration = (
  meta: Y.Map<unknown>,
  client: number,
  clock: number,
): boolean => inRecordedRange(meta, migratedByKey(client), clock);

/** Whether the Yjs clock `clock` of `client` falls inside the writes that seeded the sheet. */
export const writtenBySeed = (
  meta: Y.Map<unknown>,
  client: number,
  clock: number,
): boolean => inRecordedRange(meta, seededByKey(client), clock);

export const workbookTypeName = (root: string, name: string) =>
  `${root}/${name}`;

/**
 * Per-tab types carry no root key: Yjs repeats a type's name with every cell
 * first written to it. A doc holds one sheet.
 */
export const tabTypeName = (tab: TabId, name: string) => `t/${tab}/${name}`;

export type ParsedTypeName =
  | { tab: null; name: string }
  | { tab: TabId; name: string };

const TAB_TYPE_NAMES: ReadonlySet<string> = new Set([
  ...TAB_MAPS,
  ...TAB_ARRAYS,
]);

export function parseTypeName(
  root: string,
  full: string,
): ParsedTypeName | null {
  // The tab form first, by its known last part: a root key may itself start `t/`.
  const tab = /^t\/([^/]+)\/([^/]+)$/.exec(full);
  if (tab && TAB_TYPE_NAMES.has(tab[2])) return { tab: tab[1], name: tab[2] };
  const prefix = `${root}/`;
  if (!full.startsWith(prefix)) return null;
  return { tab: null, name: full.slice(prefix.length) };
}

export const cellKey = (row: string, col: string) => `${row}:${col}`;
export const formatKey = (row: string, col: string, prop: string) =>
  `${row}:${col}:${prop}`;
export const tabPropKey = (tab: TabId, prop: string) => `${tab}:${prop}`;
export const axisPropKey = (id: string, prop: string) => `${id}:${prop}`;

/** Key in `removed` of an entry of a tab's map, or of a workbook map with no tab. */
export const removedKey = (
  tab: TabId | null,
  map: TabMapName | WorkbookMapName,
  key: string,
) => `${tab ?? ''}|${map}|${key}`;

export const splitKey = (key: string): string[] => key.split(':');
