import type { Context } from '../context';
import type { Sheet } from '../types';

export type AxisName = 'rows' | 'cols';

const ROW_CONFIG_KEYS = [
  'rowlen',
  'customHeight',
  'rowhidden',
  'rowhidden_manual',
  'rowhidden_filter',
  'rowReadOnly',
] as const;
const COL_CONFIG_KEYS = [
  'columnlen',
  'customWidth',
  'colhidden',
  'colReadOnly',
] as const;

function remapKeys<T>(
  map: Record<string, T> | undefined,
  to: Map<number, number>,
): Record<string, T> | undefined {
  if (!map) return map;
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(map))
    out[String(to.get(Number(key)) ?? key)] = value;
  return out;
}

function remapCellKeys<T>(
  map: Record<string, T> | undefined,
  axis: AxisName,
  to: Map<number, number>,
): Record<string, T> | undefined {
  if (!map) return map;
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(map)) {
    const [r, c] = key.split('_').map(Number);
    const next =
      axis === 'rows' ? `${to.get(r) ?? r}_${c}` : `${r}_${to.get(c) ?? c}`;
    out[next] = value;
  }
  return out;
}

/**
 * Puts a sheet that keeps row and column IDs in a new order of the same IDs.
 * Cells move in place in the grid, so callers holding the grid keep a valid
 * reference; row and column settings, formula positions, validation and links
 * move with their row or column. Formula text is not rewritten here.
 */
export function permuteAxis(
  ctx: Context,
  sheet: Sheet,
  axis: AxisName,
  ids: string[],
): void {
  const current = (axis === 'rows' ? sheet.rowIds : sheet.colIds) ?? [];
  const was = new Map(current.map((id, i) => [id, i]));
  const from = ids.map((id) => was.get(id)!);
  const to = new Map(from.map((old, next) => [old, next]));
  const data = sheet.data ?? [];
  if (axis === 'rows') {
    const rows = from.map((old) => data[old]);
    rows.forEach((row, i) => {
      data[i] = row;
    });
    sheet.rowIds = [...ids];
  } else {
    for (const row of data) {
      const cells = from.map((old) => row[old] ?? null);
      cells.forEach((cell, i) => {
        row[i] = cell;
      });
    }
    sheet.colIds = [...ids];
  }
  sheet.calcChain = (sheet.calcChain ?? []).map((entry) => ({
    ...entry,
    r: axis === 'rows' ? (to.get(entry.r) ?? entry.r) : entry.r,
    c: axis === 'cols' ? (to.get(entry.c) ?? entry.c) : entry.c,
  }));
  const config = { ...sheet.config } as Record<string, unknown>;
  for (const key of axis === 'rows' ? ROW_CONFIG_KEYS : COL_CONFIG_KEYS)
    if (config[key])
      config[key] = remapKeys(config[key] as Record<string, unknown>, to);
  sheet.config = config as Sheet['config'];
  if (sheet.id === ctx.currentSheetId) ctx.config = sheet.config!;
  if (sheet.dataVerification)
    sheet.dataVerification = remapCellKeys(sheet.dataVerification, axis, to);
  if (sheet.hyperlink)
    sheet.hyperlink = remapCellKeys(sheet.hyperlink, axis, to) as never;
  ctx.formulaCache.resetDependencyIndexes();
}
