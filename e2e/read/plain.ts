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
    if (DROP.has(k) || o[k] == null || o[k] === '') continue;
    if ((k === 'row' || k === 'column') && 'range' in out) continue;
    if ((k === 'row_index' || k === 'col_index') && 'cell' in out) continue;
    out[k] = plain(o[k]);
  }
  const keys = Object.keys(out);
  return keys.length === 1 && keys[0] === 'range' ? out.range : out;
}

export function keyed(
  map: unknown,
  defs: unknown[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!map || typeof map !== 'object') return out;
  for (const [key, v] of Object.entries(map as Record<string, unknown>)) {
    const m = /^(\d+)_(\d+)$/.exec(key);
    const entry = typeof v === 'number' ? defs[v] : v;
    if (!m || entry == null) continue;
    out[a1(Number(m[1]), Number(m[2]))] = stable(plain(entry));
  }
  return out;
}
