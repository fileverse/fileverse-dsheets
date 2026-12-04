import { a1 } from './normalize';
import { stable } from './stable';

const DROP = new Set([
  'left',
  'top',
  'width',
  'height',
  'left_move',
  'top_move',
  'width_move',
  'height_move',
  'row_focus',
  'column_focus',
  'id',
  'editRuleId',
  'moveXY',
]);

const isRange = (o: Record<string, unknown>) =>
  Array.isArray(o.row) &&
  Array.isArray(o.column) &&
  typeof o.row[0] === 'number' &&
  typeof o.column[0] === 'number';

const rangeName = (row: number[], column: number[]) => {
  const from = a1(row[0], column[0]);
  const to = a1(row[1] ?? row[0], column[1] ?? column[0]);
  return from === to ? from : `${from}:${to}`;
};

export function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== 'object') return value;
  const o = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (isRange(o))
    out.range = rangeName(o.row as number[], o.column as number[]);
  if (typeof o.row_index === 'number' && typeof o.col_index === 'number')
    out.cell = a1(o.row_index, o.col_index);
  for (const k of Object.keys(o).sort()) {
    const v = o[k];
    if (DROP.has(k) || v == null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if ((k === 'row' || k === 'column') && 'range' in out) continue;
    if ((k === 'row_index' || k === 'col_index') && 'cell' in out) continue;
    out[k] = plain(o[k]);
  }
  const keys = Object.keys(out);
  return keys.length === 1 && keys[0] === 'range' ? out.range : out;
}

export function validationItem(item: unknown): unknown {
  if (!item || typeof item !== 'object') return item;
  const rule = { ...(item as Record<string, unknown>) };
  delete rule.rangeTxt;
  if (rule.type !== 'checkbox') delete rule.checked;
  return rule;
}

export function formatRangeItem(entry: unknown): unknown {
  if (!entry || typeof entry !== 'object') return entry;
  const item = { ...(entry as Record<string, unknown>) };
  const ct = item.ct as { fa?: unknown; t?: unknown } | undefined;
  if (ct && ct.fa === 'General' && (ct.t === 'g' || ct.t == null))
    delete item.ct;
  if (item.tb === '1' || item.tb === 1) delete item.tb;
  return item;
}

export const hasFormat = (entry: unknown) =>
  Object.keys(entry as Record<string, unknown>).some(
    (k) => k !== 'row' && k !== 'column',
  );

export function perSelection(entry: unknown): unknown[] {
  const e = entry as { rangeType?: unknown; range?: unknown };
  if (e?.rangeType !== 'range' || !Array.isArray(e.range) || e.range.length < 2)
    return [entry];
  return e.range.map((sel) => ({ ...e, range: [sel] }));
}

export function keyed(
  map: unknown,
  defs: unknown[] = [],
  shape: (entry: unknown) => unknown = (x) => x,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!map || typeof map !== 'object') return out;
  for (const [key, v] of Object.entries(map as Record<string, unknown>)) {
    const m = /^(\d+)_(\d+)$/.exec(key);
    const entry = typeof v === 'number' ? defs[v] : v;
    if (!m || entry == null) continue;
    out[a1(Number(m[1]), Number(m[2]))] = stable(plain(shape(entry)));
  }
  return out;
}
