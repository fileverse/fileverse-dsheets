import type { CellSnap, RawCell, RawSheet, Snapshot, TabSnap } from './types';

const VOLATILE = /\b(NOW|TODAY|RAND|RANDBETWEEN|RANDARRAY)\s*\(/i;

export function colName(c: number): string {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export const a1 = (r: number, c: number) => `${colName(c)}${r + 1}`;

const scalar = (v: unknown): CellSnap['value'] => {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
};

export function cellSnap(raw: RawCell): CellSnap | null {
  if (raw == null) return null;
  const obj = typeof raw === 'object' ? raw : { v: raw };
  const formula = typeof obj.f === 'string' && obj.f !== '' ? obj.f : null;
  if (formula && VOLATILE.test(formula))
    return { text: null, formula, value: null };
  const value = scalar(obj.v);
  const rich = obj.ct?.s?.map((part) => String(part.v ?? '')).join('');
  const useRich = rich != null && (obj.ct?.t === 'inlineStr' || obj.m == null);
  const shown = useRich ? rich : obj.m != null ? String(obj.m) : null;
  const text = shown ?? (value == null ? null : String(value));
  if (!text && formula == null && value == null) return null;
  return { text, formula, value };
}

const rowsOf = (o?: Record<string, unknown>) =>
  Object.keys(o ?? {})
    .map(Number)
    .sort((x, y) => x - y);

export function tabSnap(raw: RawSheet): TabSnap {
  const cells: Record<string, CellSnap> = {};
  const put = (r: number, c: number, v: RawCell) => {
    const s = cellSnap(v);
    if (s) cells[a1(r, c)] = s;
  };
  if (raw.data)
    raw.data.forEach((row, r) => row?.forEach((v, c) => put(r, c, v)));
  else (raw.celldata ?? []).forEach(({ r, c, v }) => put(r, c, v));
  const cfg = raw.config ?? {};
  return {
    name: raw.name,
    hidden: !!raw.hide,
    cells,
    merges: Object.values(cfg.merge ?? {})
      .map((m) => `${a1(m.r, m.c)}:${a1(m.r + m.rs - 1, m.c + m.cs - 1)}`)
      .sort(),
    hiddenRows: rowsOf(cfg.rowhidden).map((r) => r + 1),
    hiddenCols: rowsOf(cfg.colhidden).map(colName),
    rowHeights: Object.fromEntries(
      Object.entries(cfg.rowlen ?? {}).map(([k, v]) => [
        String(Number(k) + 1),
        Number(v),
      ]),
    ),
    colWidths: Object.fromEntries(
      Object.entries(cfg.columnlen ?? {}).map(([k, v]) => [
        colName(Number(k)),
        Number(v),
      ]),
    ),
    frozen: raw.frozen ? JSON.stringify(raw.frozen) : null,
  };
}

export function snapshotOf(raws: RawSheet[]): Snapshot {
  return {
    tabs: [...raws]
      .sort((x, y) => (x.order ?? 0) - (y.order ?? 0))
      .map(tabSnap),
  };
}
