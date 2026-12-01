import {
  migratedAxisId,
  isValidTabId,
  newTabId,
  SHORT_TAB_ID_LENGTH,
} from '../ids';
import { splitKey } from '../layout';
import type {
  CellRef,
  CellResult,
  Command,
  Json,
  RangeEntry,
  TabId,
} from '../types';
import { readPlainV1Sheet } from './read-v1';
import {
  migrationResolver,
  namesToV2,
  planTabs,
  sheetToV2,
  type V2Tab,
} from './to-v2';

type Plain = Record<string, unknown>;

/** Imported sheets as v2 tabs, and their defined names as the store keeps them. */
export type ImportedSheets = { tabs: V2Tab[]; names: Record<string, Json> };

const freshTabId = (taken: ReadonlySet<string>): TabId => {
  let id: string;
  do id = newTabId();
  while (taken.has(id));
  return id;
};

/**
 * Converts plain v1 sheet objects (as an XLSX, CSV or template import parses
 * them) the way the migration converts a stored sheet. A sheet whose ID is
 * taken by an existing tab, is not a valid tab ID, or is longer than a short
 * ID (an engine uuid), gets a new short one; defined
 * names follow their sheet's new ID. Formulas resolve tab names among the
 * imported sheets.
 */
export function importV1Sheets(
  sheets: Plain[],
  taken: ReadonlySet<string>,
  definedNames: Plain[] = [],
): ImportedSheets {
  const workbook = {
    sheets: sheets.map((raw, index) => readPlainV1Sheet(raw, index)),
    commentAnchors: {},
    definedNames: Object.fromEntries(
      definedNames.map((dn, i) => [
        typeof dn.id === 'string' ? dn.id : `dn${i}`,
        dn,
      ]),
    ),
  };
  const used = new Set(taken);
  const refs = planTabs(workbook).map((ref) => {
    const tab =
      used.has(ref.tab) ||
      !isValidTabId(ref.tab) ||
      ref.tab.length > SHORT_TAB_ID_LENGTH
        ? freshTabId(used)
        : ref.tab;
    used.add(tab);
    return { ...ref, tab };
  });
  const resolver = migrationResolver(refs);
  const bySheet = new Map(workbook.sheets.map((s) => [s.index, s]));
  return {
    tabs: refs.map((ref) => sheetToV2(bySheet.get(ref.index)!, ref, resolver)),
    names: namesToV2(workbook, refs),
  };
}

const cellOf = (key: string): CellRef => {
  const [row, col] = splitKey(key);
  return { row, col };
};

/**
 * The store commands that add one converted tab after `after` with all its
 * content, and its formula results (written outside undo history). Ranges go
 * before cell formats: a range clears the cell formats it covers, and a cell's
 * own format wins over a range, as the migration stores them.
 */
export function v2TabCommands(
  tab: V2Tab,
  after: TabId | null,
): { commands: Command[]; results: Array<CellRef & { result: CellResult }> } {
  const id = tab.ref.tab;
  const commands: Command[] = [
    {
      op: 'addTab',
      tab: id,
      name: tab.ref.name,
      after,
      rows: Array.from({ length: tab.ref.rows }, (_, i) => migratedAxisId(i)),
      cols: Array.from({ length: tab.ref.cols }, (_, i) => migratedAxisId(i)),
    },
    { op: 'setTabProps', tab: id, props: tab.tabProps },
  ];
  const ranges = Object.entries(tab.ranges).sort(
    ([, a], [, b]) => (a as RangeEntry).seq - (b as RangeEntry).seq,
  );
  for (const [rangeId, entry] of ranges)
    commands.push({
      op: 'setRange',
      tab: id,
      id: rangeId,
      range: entry.range,
      kind: entry.kind,
      props: entry.props,
    });
  const cells = Object.entries(tab.cells).map(([key, content]) => ({
    ...cellOf(key),
    content,
  }));
  if (cells.length > 0) commands.push({ op: 'setCells', tab: id, cells });
  const formats = new Map<string, CellRef & { props: Record<string, Json> }>();
  for (const [key, value] of Object.entries(tab.format)) {
    const [row, col, prop] = splitKey(key);
    const cell = formats.get(`${row}:${col}`) ?? { row, col, props: {} };
    cell.props[prop] = value;
    formats.set(`${row}:${col}`, cell);
  }
  if (formats.size > 0)
    commands.push({ op: 'setFormat', tab: id, cells: [...formats.values()] });
  const links = Object.entries(tab.links).map(([key, link]) => ({
    ...cellOf(key),
    link,
  }));
  if (links.length > 0) commands.push({ op: 'setLinks', tab: id, links });
  for (const [axis, props] of [
    ['rows', tab.rowProps],
    ['cols', tab.colProps],
  ] as const) {
    const list = Object.entries(props).map(([key, value]) => {
      const [axisId, prop] = splitKey(key);
      return { id: axisId, prop, value };
    });
    if (list.length > 0)
      commands.push({ op: 'setAxisProps', tab: id, axis, props: list });
  }
  for (const type of ['merges', 'dv', 'cf', 'entries'] as const)
    for (const [entryId, value] of Object.entries(tab[type]))
      commands.push({
        op: 'setEntry',
        tab: id,
        type,
        id: entryId,
        value: value as Json,
      });
  for (const [key, value] of Object.entries(tab.props))
    commands.push({ op: 'setTabValue', tab: id, key, value });
  const results = Object.entries(tab.results).map(([key, result]) => ({
    ...cellOf(key),
    result,
  }));
  return { commands, results };
}
