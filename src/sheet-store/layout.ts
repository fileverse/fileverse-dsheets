import type * as Y from 'yjs';
import type { TabId, TabMapName, WorkbookMapName } from './types';

export const WORKBOOK_MAPS: readonly WorkbookMapName[] = [
  'meta',
  'tabs',
  'deletedTabs',
  'names',
  'commentAnchors',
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

/** Whether the Yjs clock `clock` of `client` falls inside that client's migration writes. */
export function writtenByMigration(
  meta: Y.Map<unknown>,
  client: number,
  clock: number,
): boolean {
  const range = meta.get(migratedByKey(client));
  return (
    Array.isArray(range) &&
    clock >= (range[0] as number) &&
    clock < (range[1] as number)
  );
}

export const workbookTypeName = (root: string, name: string) =>
  `${root}/${name}`;

export const tabTypeName = (root: string, tab: TabId, name: string) =>
  `${root}/t/${tab}/${name}`;

export type ParsedTypeName =
  | { tab: null; name: string }
  | { tab: TabId; name: string };

export function parseTypeName(
  root: string,
  full: string,
): ParsedTypeName | null {
  const prefix = `${root}/`;
  if (!full.startsWith(prefix)) return null;
  const rest = full.slice(prefix.length);
  if (!rest.startsWith('t/')) return { tab: null, name: rest };
  const slash = rest.indexOf('/', 2);
  if (slash === -1) return null;
  return { tab: rest.slice(2, slash), name: rest.slice(slash + 1) };
}

export const cellKey = (row: string, col: string) => `${row}:${col}`;
export const formatKey = (row: string, col: string, prop: string) =>
  `${row}:${col}:${prop}`;
export const tabPropKey = (tab: TabId, prop: string) => `${tab}:${prop}`;
export const axisPropKey = (id: string, prop: string) => `${id}:${prop}`;

export const splitKey = (key: string): string[] => key.split(':');
