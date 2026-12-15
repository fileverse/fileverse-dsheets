import { toStoredFormula, type FormulaResolver } from '../formula/convert';
import {
  isValidAxisId,
  isValidTabId,
  migratedAxisId,
  migratedAxisIndex,
} from '../ids';
import { cellKey, formatKey } from '../layout';
import type {
  AxisPoint,
  CellContent,
  CellResult,
  Json,
  JsonObject,
  MergeEntry,
  RangeEntry,
  RangeRef,
  RefToken,
  RuleEntry,
  TabId,
} from '../types';
import { v1KeyPosition, type V1Sheet, type V1Workbook } from './read-v1';

type Plain = Record<string, unknown>;

/** Style attributes v1 keeps per cell and in `config.cellFormatRanges`. */
export const V1_STYLE_KEYS = [
  'tb',
  'ht',
  'vt',
  'tr',
  'fs',
  'ff',
  'fc',
  'bl',
  'it',
  'un',
  'cl',
  'bg',
] as const;

/** Per-cell fields that v2 derives instead of storing. */
const DERIVED_CELL_KEYS = new Set(['mc', 'hl', 'ps', 'error']);

export const TAB_PROP_KEYS: Record<string, string> = {
  name: 'name',
  color: 'color',
  hide: 'hidden',
  zoomRatio: 'zoom',
  defaultRowHeight: 'defaultRowHeight',
  defaultColWidth: 'defaultColWidth',
  showGridLines: 'showGridLines',
  frozen: 'frozen',
};

/** Sheet keys with a v2 home elsewhere, or derived, or editor state that is not content. */
const HANDLED_SHEET_KEYS = new Set([
  ...Object.keys(TAB_PROP_KEYS),
  'id',
  'order',
  'status',
  'row',
  'column',
  'celldata',
  'config',
  'calcChain',
  'dataVerification',
  'dataVerificationDefs',
  'hyperlink',
  'luckysheet_conditionformat_save',
  'luckysheet_alternateformat_save',
  'conditionRules',
  'filter',
  'filter_select',
  'images',
  'iframes',
  'dataBlockCalcFunction',
  'liveQueryList',
  'index',
  'luckysheet_select_save',
  'luckysheet_selection_range',
  'isPivotTable',
  'pivotTable',
  'freezen',
  'scrollLeft',
  'scrollTop',
  'chart',
  'addRows',
  'data',
  'dynamicArray',
  'dynamicArray_compute',
]);

export const ROW_CONFIG: Record<string, string> = {
  rowlen: 'len',
  customHeight: 'custom',
  rowhidden: 'hidden',
  rowhidden_manual: 'hiddenManual',
  rowhidden_filter: 'hiddenFilter',
  rowReadOnly: 'readOnly',
};
export const COL_CONFIG: Record<string, string> = {
  columnlen: 'len',
  customWidth: 'custom',
  colhidden: 'hidden',
  colReadOnly: 'readOnly',
};
const HANDLED_CONFIG_KEYS = new Set([
  ...Object.keys(ROW_CONFIG),
  ...Object.keys(COL_CONFIG),
  'merge',
  'borderInfo',
  'cellFormatRanges',
  'authority',
  'sheetCompactionRev',
]);

export type V1TabRef = {
  index: number;
  v1Id: unknown;
  tab: TabId;
  name: string;
  rows: number;
  cols: number;
};

export type V2Tab = {
  ref: V1TabRef;
  tabProps: Record<string, Json>;
  cells: Record<string, CellContent>;
  results: Record<string, CellResult>;
  format: Record<string, Json>;
  links: Record<string, Json>;
  rowProps: Record<string, Json>;
  colProps: Record<string, Json>;
  ranges: Record<string, RangeEntry>;
  merges: Record<string, MergeEntry>;
  dv: Record<string, RuleEntry>;
  cf: Record<string, RuleEntry>;
  entries: Record<string, Json>;
  props: Record<string, Json>;
};

const isObject = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isIndex = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;

const json = (value: unknown): Json =>
  JSON.parse(JSON.stringify(value ?? null)) as Json;

const omit = (value: Plain, keys: string[]): Plain =>
  Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)));

const rowId = migratedAxisId;
const colId = migratedAxisId;

const cellRange = (
  r1: number,
  r2: number,
  c1: number,
  c2: number,
): RangeRef => ({
  kind: 'cells',
  r1: rowId(Math.min(r1, r2)),
  r2: rowId(Math.max(r1, r2)),
  c1: colId(Math.min(c1, c2)),
  c2: colId(Math.max(c1, c2)),
});

/** A v1 selection `{ row: [r1, r2], column: [c1, c2] }` as an ID range, or null. */
function selectionRange(sel: unknown): RangeRef | null {
  if (!isObject(sel) || !Array.isArray(sel.row) || !Array.isArray(sel.column))
    return null;
  const [r1, r2] = sel.row as unknown[];
  const [c1, c2] = sel.column as unknown[];
  if (![r1, r2, c1, c2].every(isIndex)) return null;
  return cellRange(r1 as number, r2 as number, c1 as number, c2 as number);
}

/** Last 0-based row and column of an XLSX sheet. */
const LAST_ROW = 1048575;
const LAST_COL = 16383;

const isWhole = (ends: unknown, last: number) =>
  Array.isArray(ends) && ends[0] === 0 && isIndex(ends[1]) && ends[1] >= last;

const runsToEnd = (ends: unknown, last: number): ends is number[] =>
  Array.isArray(ends) && isIndex(ends[1]) && ends[1] >= last;

/**
 * A rule's selection as a range. One that spans every row or column of an
 * XLSX sheet names whole columns or rows; one that starts later and runs to
 * the end is cut at the tab's last row or column.
 */
function ruleRange(sel: unknown, tab: V1TabRef): RangeRef | null {
  if (!isObject(sel) || !Array.isArray(sel.row) || !Array.isArray(sel.column))
    return null;
  const allRows = isWhole(sel.row, LAST_ROW);
  const allCols = isWhole(sel.column, LAST_COL);
  if (allRows && allCols) return { kind: 'all' };
  const cut = (ends: unknown[], last: number, size: number) =>
    runsToEnd(ends, last) ? [ends[0], size - 1] : ends;
  const cells = selectionRange({
    row: allRows ? [0, 0] : cut(sel.row, LAST_ROW, tab.rows),
    column: allCols ? [0, 0] : cut(sel.column, LAST_COL, tab.cols),
  });
  if (cells?.kind !== 'cells') return null;
  if (allRows) return { kind: 'cols', c1: cells.c1, c2: cells.c2 };
  if (allCols) return { kind: 'rows', r1: cells.r1, r2: cells.r2 };
  return cells;
}

/** The ends of a rule's selection that the grid has to reach. */
const sizedEnds = (ends: unknown, last: number): unknown => {
  if (!runsToEnd(ends, last)) return ends;
  return isWhole(ends, last) ? [] : [ends[0]];
};

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isObject(value) ? Object.values(value) : [];

function hasMeaningfulContent(cell: unknown): boolean {
  if (cell == null) return false;
  if (typeof cell !== 'object') return cell !== '';
  const c = cell as Plain;
  if (c.v != null && c.v !== '') return true;
  if (typeof c.f === 'string' && c.f.length > 0) return true;
  if (c.mc != null || c.hl != null) return true;
  if (typeof c.m === 'string' && c.m.length > 0) return true;
  const inline = (c.ct as Plain | undefined)?.s;
  return (
    Array.isArray(inline) &&
    inline.some((part) => part?.v != null && String(part.v).length > 0)
  );
}

/** A range's attributes over a cell, as the v1 grid builder applies them. */
function applyRange(cell: unknown, range: Plain): Plain {
  const styleOf = (source: Plain) => {
    const out: Plain = {};
    for (const key of V1_STYLE_KEYS)
      if (source[key] != null) out[key] = source[key];
    return out;
  };
  if (isObject(cell) && hasMeaningfulContent(cell)) {
    const next: Plain = { ...cell, ...styleOf(range) };
    if (range.ct)
      next.ct = { ...((cell.ct as Plain) ?? {}), ...(range.ct as Plain) };
    return next;
  }
  const merged: Plain = isObject(cell) ? { ...cell, ...range } : { ...range };
  const next: Plain = styleOf(merged);
  if (merged.ct) next.ct = { ...(merged.ct as Plain) };
  if (!isObject(cell) && cell != null) next.v = cell;
  return next;
}

/** A v1 cell value split into v2 content, result and per-cell style. */
export function splitV1Cell(
  value: unknown,
  formulaTab: TabId,
  resolver: FormulaResolver,
): {
  content?: CellContent;
  result?: CellResult;
  format: Record<string, Json>;
} {
  if (!isObject(value)) {
    return value == null || value === ''
      ? { format: {} }
      : { content: { v: value as string | number | boolean }, format: {} };
  }
  const format: Record<string, Json> = {};
  const content: Plain = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined || v === null || DERIVED_CELL_KEYS.has(key)) continue;
    if ((V1_STYLE_KEYS as readonly string[]).includes(key)) {
      format[key] = json(v);
    } else {
      content[key] = json(v);
    }
  }
  if (typeof content.f === 'string' && content.f.length > 0) {
    const fx = toStoredFormula(content.f, formulaTab, resolver);
    const result: CellResult = { v: (content.v ?? null) as CellResult['v'] };
    if (content.m !== undefined && content.m !== null)
      result.m = content.m as string | number;
    delete content.v;
    delete content.m;
    if (fx) {
      delete content.f;
      content.fx = fx;
    }
    return { content: content as CellContent, result, format };
  }
  if (content.f !== undefined && !content.f) delete content.f;
  const meaningful =
    Object.keys(content).some((k) => k !== 'v' && k !== 'm') ||
    hasMeaningfulContent(content);
  return meaningful ? { content: content as CellContent, format } : { format };
}

const indexKeys = (record: unknown): number[] =>
  isObject(record) ? Object.keys(record).map(Number).filter(isIndex) : [];

/** Grid size of a v1 sheet: as the v1 grid builder sizes it, grown to cover every positional structure. */
const DEFAULT_ROWS = 84;
const DEFAULT_COLS = 60;

function extentOf(sheet: V1Sheet): { rows: number; cols: number } {
  let rows = 0;
  let cols = 0;
  const note = (r: number | null, c: number | null) => {
    if (r !== null && isIndex(r)) rows = Math.max(rows, r + 1);
    if (c !== null && isIndex(c)) cols = Math.max(cols, c + 1);
  };
  const noteSel = (sel: unknown) => {
    if (!isObject(sel)) return;
    for (const r of asList(sel.row)) note(r as number, null);
    for (const c of asList(sel.column)) note(null, c as number);
  };
  for (const cell of sheet.cells) note(cell.r, cell.c);
  const { raw, config } = sheet;
  if (
    isIndex(raw.row) &&
    isIndex(raw.column) &&
    (raw.row as number) > 0 &&
    (raw.column as number) > 0
  ) {
    note((raw.row as number) - 1, (raw.column as number) - 1);
  }
  for (const range of asList(config.cellFormatRanges)) noteSel(range);
  for (const merge of asList(config.merge)) {
    if (isObject(merge) && isIndex(merge.r) && isIndex(merge.c)) {
      note(
        (merge.r as number) + Math.max(1, Number(merge.rs) || 1) - 1,
        (merge.c as number) + Math.max(1, Number(merge.cs) || 1) - 1,
      );
    }
  }
  for (const border of asList(config.borderInfo)) {
    if (!isObject(border)) continue;
    if (isObject(border.value))
      note(border.value.row_index as number, border.value.col_index as number);
    for (const sel of asList(border.range)) noteSel(sel);
  }
  for (const key of Object.keys(ROW_CONFIG))
    for (const r of indexKeys(config[key])) note(r, null);
  for (const key of Object.keys(COL_CONFIG))
    for (const c of indexKeys(config[key])) note(null, c);
  for (const map of [
    sheet.dataVerification,
    raw.hyperlink,
    raw.dataBlockCalcFunction,
    raw.liveQueryList,
  ]) {
    if (!isObject(map)) continue;
    for (const key of Object.keys(map)) {
      const pos = v1KeyPosition(key);
      if (pos) note(pos[0], pos[1]);
    }
  }
  for (const rule of asList(raw.luckysheet_conditionformat_save)) {
    if (!isObject(rule)) continue;
    for (const sel of [
      ...asList(rule.cellrange),
      ...asList(rule.conditionRange),
    ]) {
      if (!isObject(sel)) continue;
      noteSel({
        row: sizedEnds(sel.row, LAST_ROW),
        column: sizedEnds(sel.column, LAST_COL),
      });
    }
  }
  for (const alt of asList(raw.luckysheet_alternateformat_save)) {
    if (isObject(alt)) noteSel(alt.cellrange);
  }
  noteSel(raw.filter_select);
  // Without a stored count the v1 editor showed its default grid.
  if (!(isIndex(raw.row) && (raw.row as number) > 0))
    rows = Math.max(rows, DEFAULT_ROWS);
  if (!(isIndex(raw.column) && (raw.column as number) > 0))
    cols = Math.max(cols, DEFAULT_COLS);
  return { rows: Math.max(rows, 1), cols: Math.max(cols, 1) };
}

/**
 * Tab ID, name and size of every v1 sheet, in tab order. A v1 ID that is not a
 * valid tab ID, or repeats an earlier one, becomes `mt<index>`.
 */
export function planTabs(workbook: V1Workbook): V1TabRef[] {
  const used = new Set<string>();
  const order = (s: V1Sheet) =>
    typeof s.raw.order === 'number' ? s.raw.order : Infinity;
  const sorted = [...workbook.sheets].sort(
    (a, b) => order(a) - order(b) || a.index - b.index,
  );
  return sorted.map((sheet) => {
    const v1Id = sheet.raw.id;
    const candidate = typeof v1Id === 'number' ? String(v1Id) : v1Id;
    const tab =
      isValidTabId(candidate) && !used.has(candidate)
        ? candidate
        : `mt${sheet.index}`;
    used.add(tab);
    const name =
      typeof sheet.raw.name === 'string'
        ? sheet.raw.name
        : `Sheet${sheet.index + 1}`;
    return { index: sheet.index, v1Id, tab, name, ...extentOf(sheet) };
  });
}

/** Formula resolver for the migration: v1 positions as migrated IDs. */
export function migrationResolver(refs: V1TabRef[]): FormulaResolver {
  const byTab = new Map(refs.map((r) => [r.tab, r]));
  const size = (tab: TabId, axis: 'rows' | 'cols') =>
    byTab.get(tab)?.[axis] ?? 0;
  return {
    tabIdByName: (name) => refs.find((r) => r.name === name)?.tab ?? null,
    tabNameById: (id) => byTab.get(id)?.name ?? null,
    tabNames: () => refs.map((r) => r.name),
    idAt: (tab, axis, index) =>
      index < size(tab, axis) ? migratedAxisId(index) : null,
    indexOf: (tab, axis, id) => {
      const index = migratedAxisIndex(id);
      return index >= 0 && index < size(tab, axis) ? index : -1;
    },
  };
}

/** Groups equal per-cell validation rules into one entry each, with their cells as rectangles. */
function groupValidation(dv: Record<string, Plain>): Record<string, RuleEntry> {
  const groups = new Map<
    string,
    { rule: Json; cells: Array<[number, number]> }
  >();
  const keys = Object.keys(dv)
    .map((key) => ({ key, pos: v1KeyPosition(key) }))
    .filter((k): k is { key: string; pos: [number, number] } => k.pos !== null)
    .sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);
  for (const { key, pos } of keys) {
    const rule = json(omit(dv[key], ['rangeTxt']));
    const id = JSON.stringify(rule);
    if (!groups.has(id)) groups.set(id, { rule, cells: [] });
    groups.get(id)!.cells.push(pos);
  }
  const out: Record<string, RuleEntry> = {};
  let k = 0;
  for (const { rule, cells } of groups.values()) {
    const byCol = new Map<number, number[]>();
    for (const [r, c] of cells) {
      if (!byCol.has(c)) byCol.set(c, []);
      byCol.get(c)!.push(r);
    }
    const runs: Array<{ r1: number; r2: number; c1: number; c2: number }> = [];
    for (const c of [...byCol.keys()].sort((a, b) => a - b)) {
      const rows = byCol.get(c)!.sort((a, b) => a - b);
      let start = rows[0];
      for (let i = 1; i <= rows.length; i += 1) {
        if (i < rows.length && rows[i] === rows[i - 1] + 1) continue;
        const r1 = start;
        const r2 = rows[i - 1];
        const left = runs.find(
          (x) => x.r1 === r1 && x.r2 === r2 && x.c2 === c - 1,
        );
        if (left) left.c2 = c;
        else runs.push({ r1, r2, c1: c, c2: c });
        start = rows[i];
      }
    }
    k += 1;
    out[`v1dv${k}`] = {
      ranges: runs.map((x) => cellRange(x.r1, x.r2, x.c1, x.c2)),
      rule,
      seq: k,
    };
  }
  return out;
}

function filterToV2(filter: unknown): Json | null {
  if (!isObject(filter)) return null;
  const out: JsonObject = {};
  for (const [key, entry] of Object.entries(filter)) {
    if (!isObject(entry)) continue;
    const col = isIndex(entry.cindex)
      ? (entry.cindex as number)
      : (Number(entry.stc) || 0) + Number(key);
    if (!isIndex(col)) continue;
    const rest = omit(entry, [
      'rowhidden',
      'str',
      'edr',
      'cindex',
      'stc',
      'edc',
    ]);
    const hiddenRows = indexKeys(entry.rowhidden)
      .sort((a, b) => a - b)
      .map(rowId);
    out[colId(col)] = { ...(json(rest) as JsonObject), hiddenRows };
  }
  return out;
}

/** One v1 sheet as v2 content, keyed as the store keys it. */
export function sheetToV2(
  sheet: V1Sheet,
  ref: V1TabRef,
  resolver: FormulaResolver,
): V2Tab {
  const { raw, config } = sheet;
  const out: V2Tab = {
    ref,
    tabProps: {},
    cells: {},
    results: {},
    format: {},
    links: {},
    rowProps: {},
    colProps: {},
    ranges: {},
    merges: {},
    dv: {},
    cf: {},
    entries: {},
    props: {},
  };

  for (const [v1Key, prop] of Object.entries(TAB_PROP_KEYS)) {
    if (raw[v1Key] !== undefined && raw[v1Key] !== null)
      out.tabProps[prop] = json(raw[v1Key]);
  }
  out.tabProps.name = ref.name;
  if (config.authority !== undefined)
    out.tabProps.authority = json(config.authority);
  const extraSheet = Object.fromEntries(
    Object.entries(raw).filter(([k]) => !HANDLED_SHEET_KEYS.has(k)),
  );
  if (Object.keys(extraSheet).length > 0)
    out.tabProps.v1Extra = json(extraSheet);
  const extraConfig = Object.fromEntries(
    Object.entries(config).filter(([k]) => !HANDLED_CONFIG_KEYS.has(k)),
  );
  if (Object.keys(extraConfig).length > 0)
    out.tabProps.v1Config = json(extraConfig);

  const formatRanges = asList(config.cellFormatRanges).filter(isObject);
  const inRange = (range: Plain, r: number, c: number) => {
    const rows = range.row as number[];
    const cols = range.column as number[];
    return (
      Array.isArray(rows) &&
      Array.isArray(cols) &&
      r >= rows[0] &&
      r <= rows[1] &&
      c >= cols[0] &&
      c <= cols[1]
    );
  };
  for (const cell of sheet.cells) {
    let value = cell.v;
    for (const range of formatRanges)
      if (inRange(range, cell.r, cell.c)) value = applyRange(value, range);
    const { content, result, format } = splitV1Cell(value, ref.tab, resolver);
    const key = cellKey(rowId(cell.r), colId(cell.c));
    if (content) out.cells[key] = content;
    if (result) out.results[key] = result;
    for (const [prop, v] of Object.entries(format))
      out.format[formatKey(rowId(cell.r), colId(cell.c), prop)] = v;
  }

  let seq = 0;
  formatRanges.forEach((range, i) => {
    const r = selectionRange(range);
    if (!r) return;
    const props: JsonObject = {};
    for (const key of [...V1_STYLE_KEYS, 'ct'])
      if (range[key] != null) props[key] = json(range[key]);
    seq += 1;
    out.ranges[`v1f${i}`] = { range: r, kind: 'format', props, seq };
  });
  asList(config.borderInfo).forEach((border, i) => {
    if (!isObject(border)) return;
    if (border.rangeType === 'cell' && isObject(border.value)) {
      const { row_index, col_index } = border.value;
      const sides = omit(border.value, ['row_index', 'col_index']);
      if (!isIndex(row_index) || !isIndex(col_index)) return;
      seq += 1;
      out.ranges[`v1b${i}`] = {
        range: cellRange(row_index, row_index, col_index, col_index),
        kind: 'border',
        props: { rangeType: 'cell', ...(json(sides) as JsonObject) },
        seq,
      };
      return;
    }
    const rest = omit(border, ['range']);
    seq += 1;
    asList(border.range).forEach((sel, j) => {
      const r = selectionRange(sel);
      if (r)
        out.ranges[`v1b${i}x${j}`] = {
          range: r,
          kind: 'border',
          props: json(rest) as JsonObject,
          seq,
        };
    });
  });

  for (const merge of asList(config.merge)) {
    if (!isObject(merge) || !isIndex(merge.r) || !isIndex(merge.c)) continue;
    const rs = Math.max(1, Number(merge.rs) || 1);
    const cs = Math.max(1, Number(merge.cs) || 1);
    out.merges[`v1m${merge.r}x${merge.c}`] = {
      range: cellRange(
        merge.r as number,
        (merge.r as number) + rs - 1,
        merge.c as number,
        (merge.c as number) + cs - 1,
      ),
    };
  }

  for (const [v1Key, prop] of Object.entries(ROW_CONFIG)) {
    if (!isObject(config[v1Key])) continue;
    for (const [index, value] of Object.entries(config[v1Key] as Plain)) {
      if (isIndex(Number(index)))
        out.rowProps[`${rowId(Number(index))}:${prop}`] = json(value);
    }
  }
  for (const [v1Key, prop] of Object.entries(COL_CONFIG)) {
    if (!isObject(config[v1Key])) continue;
    for (const [index, value] of Object.entries(config[v1Key] as Plain)) {
      if (isIndex(Number(index)))
        out.colProps[`${colId(Number(index))}:${prop}`] = json(value);
    }
  }

  out.dv = groupValidation(sheet.dataVerification);

  if (isObject(raw.hyperlink)) {
    for (const [key, link] of Object.entries(raw.hyperlink)) {
      const pos = v1KeyPosition(key);
      if (pos && link != null)
        out.links[cellKey(rowId(pos[0]), colId(pos[1]))] = json(link);
    }
  }

  asList(raw.luckysheet_conditionformat_save).forEach((rule, i) => {
    if (!isObject(rule)) return;
    const rest = omit(rule, ['cellrange', 'conditionRange']);
    const ranges = asList(rule.cellrange)
      .map((sel) => ruleRange(sel, ref))
      .filter((r): r is RangeRef => r !== null);
    if (ranges.length === 0) return;
    const converted = asList(rule.conditionRange)
      .map((sel) => ruleRange(sel, ref))
      .filter((r): r is RangeRef => r !== null);
    const ruleJson = json(rest) as JsonObject;
    if (converted.length > 0) ruleJson.conditionRange = json(converted);
    out.cf[`v1cf${i}`] = { ranges, rule: ruleJson, seq: i + 1 };
  });

  asList(raw.luckysheet_alternateformat_save).forEach((alt, i) => {
    if (!isObject(alt)) return;
    const rest = omit(alt, ['cellrange']);
    const range = selectionRange(alt.cellrange);
    if (range)
      out.entries[`v1alt${i}`] = {
        kind: 'alternateFormat',
        range: json(range),
        value: json(rest),
      };
  });
  asList(raw.images).forEach((image, i) => {
    if (isObject(image))
      out.entries[`v1img${i}`] = {
        ...(json(image) as JsonObject),
        kind: 'image',
      };
  });
  asList(raw.iframes).forEach((frame, i) => {
    if (isObject(frame))
      out.entries[`v1ifr${i}`] = {
        ...(json(frame) as JsonObject),
        kind: 'iframe',
      };
  });
  if (isObject(raw.dataBlockCalcFunction)) {
    for (const [key, block] of Object.entries(raw.dataBlockCalcFunction)) {
      const pos = v1KeyPosition(key);
      if (!pos || !isObject(block)) continue;
      const rest = omit(block, [
        'row',
        'column',
        'rowRefrenced',
        'columnRefrenced',
      ]);
      const rowsRef = asList(block.rowRefrenced);
      const colsRef = asList(block.columnRefrenced);
      const referenced = rowsRef
        .map((r, i) => [r, colsRef[i]])
        .filter(([r, c]) => isIndex(r) && isIndex(c))
        .map(([r, c]) => ({
          row: rowId(r as number),
          col: colId(c as number),
        }));
      out.entries[`v1db${pos[0]}x${pos[1]}`] = {
        ...(json(rest) as JsonObject),
        kind: 'dataBlock',
        row: rowId(pos[0]),
        col: colId(pos[1]),
        referenced,
      };
    }
  }
  if (isObject(raw.liveQueryList)) {
    for (const [key, query] of Object.entries(raw.liveQueryList)) {
      const pos = v1KeyPosition(key);
      if (!pos || !isObject(query)) continue;
      const data = isObject(query.data) ? query.data : {};
      const restData = omit(data, ['row', 'column', 'id', 'subSheetId']);
      out.entries[`v1lq${pos[0]}x${pos[1]}`] = {
        kind: 'liveQuery',
        row: rowId(pos[0]),
        col: colId(pos[1]),
        data: json(restData),
        cellData: json(query.cellData),
      };
    }
  }

  const filterRange = selectionRange(raw.filter_select);
  if (filterRange) out.props.filterRange = json(filterRange);
  const filter = filterToV2(raw.filter);
  if (filter && Object.keys(filter as JsonObject).length > 0)
    out.props.filter = filter;
  return out;
}

/** Comment anchors: alias to `{ tab, row, col }`, or `{ detached: true }`. */
export function anchorsToV2(
  workbook: V1Workbook,
  refs: V1TabRef[],
): Record<string, Json> {
  const tabFor = (prefix: string): TabId | null => {
    const byId = refs.find((r) => String(r.v1Id) === prefix);
    if (byId) return byId.tab;
    const n = Number(prefix);
    if (!Number.isInteger(n)) return null;
    const byOrder = refs.find(
      (r) => workbook.sheets.find((s) => s.index === r.index)?.raw.order === n,
    );
    return byOrder?.tab ?? refs.find((r) => r.index === n)?.tab ?? null;
  };
  const out: Record<string, Json> = {};
  for (const [alias, value] of Object.entries(workbook.commentAnchors)) {
    if (!isValidAxisId(alias)) continue;
    if (value.includes('WITHOUT')) {
      out[alias] = { detached: true };
      continue;
    }
    const parts = value.split('_');
    const [prefix, r, c] =
      parts.length === 2
        ? ['0', parts[0], parts[1]]
        : [parts.slice(0, -2).join('_'), parts.at(-2)!, parts.at(-1)!];
    const tab = tabFor(prefix);
    if (tab === null || !isIndex(Number(r)) || !isIndex(Number(c))) continue;
    out[alias] = { tab, row: rowId(Number(r)), col: colId(Number(c)) };
  }
  return out;
}

/** A row or column ID, or the position itself past the tab's last one. */
const namePoint = (index: number, size: number): AxisPoint =>
  index < size ? migratedAxisId(index) : index;

/** The token of a name's `{ row, column }` on a tab, or null when it is not one. */
function nameRef(sel: unknown, tab: V1TabRef): RefToken | null {
  if (!selectionRange(sel)) return null;
  const { row, column } = sel as { row: number[]; column: number[] };
  return {
    t: 'range',
    tab: tab.tab,
    r1: namePoint(Math.min(row[0], row[1]), tab.rows),
    c1: namePoint(Math.min(column[0], column[1]), tab.cols),
    r2: namePoint(Math.max(row[0], row[1]), tab.rows),
    c2: namePoint(Math.max(column[0], column[1]), tab.cols),
  };
}

/** Defined names: `{ name, ref, scope, localSheetId?, comment? }` with `ref` as a range token. */
export function namesToV2(
  workbook: V1Workbook,
  refs: V1TabRef[],
): Record<string, Json> {
  const refOf = (id: unknown) =>
    refs.find((r) => String(r.v1Id) === String(id));
  const tabOf = (id: unknown) => refOf(id)?.tab ?? null;
  const out: Record<string, Json> = {};
  const byId = Object.entries(workbook.definedNames).sort(([x], [y]) =>
    x < y ? -1 : x > y ? 1 : 0,
  );
  byId.forEach(([id, dn], i) => {
    const tab = refOf(dn.sheetId);
    const ref = tab ? nameRef(dn.range, tab) : null;
    if (typeof dn.name !== 'string' || !ref) return;
    const entry: JsonObject = {
      name: dn.name,
      ref: json(ref),
      scope: json(dn.scope ?? 'workbook'),
    };
    if (dn.localSheetId != null)
      entry.localSheetId = tabOf(dn.localSheetId) ?? json(dn.localSheetId);
    if (dn.comment != null) entry.comment = json(dn.comment);
    out[isValidAxisId(id) ? id : `v1dn${i}`] = entry;
  });
  return out;
}
