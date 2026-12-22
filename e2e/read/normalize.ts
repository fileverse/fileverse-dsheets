import type { CellSnap, RawCell, RawSheet, Snapshot, TabSnap } from './types';
import {
  formatRangeItem,
  hasFormat,
  keyed,
  perSelection,
  plain,
  validationItem,
} from './plain';
import { stable } from './stable';
import type { RawCellObject } from './types';

const STYLE_KEYS = [
  'bl',
  'it',
  'ff',
  'fs',
  'fc',
  'bg',
  'ht',
  'vt',
  'tb',
  'cl',
  'un',
  'tr',
] as const;

export function styleOf(obj: RawCellObject): string | undefined {
  const s: Record<string, string> = {};
  for (const k of STYLE_KEYS) {
    const v = obj[k];
    if (v != null && v !== '') s[k] = String(v);
  }
  const fa = obj.ct?.fa;
  if (fa != null && fa !== '' && fa !== 'General') s.fa = String(fa);
  if (obj.ps != null) s.ps = 'comment';
  return Object.keys(s).length ? JSON.stringify(s) : undefined;
}

const ALIGN = { 0: 'center', 1: 'left', 2: 'right' } as const;

// The grid's own rule, copied from normalizedCellAttr and isRealNum in
// src/sheet-engine/core/modules: most cells hold no `ht`, and the grid then
// draws numbers on the right and everything else on the left.
const isRealNum = (v: unknown) =>
  v != null &&
  typeof v !== 'boolean' &&
  String(v).replace(/\s/g, '') !== '' &&
  !/^0x[a-f0-9]+$/i.test(String(v)) &&
  !Number.isNaN(Number(v));

const ERROR_CODE =
  /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|CIRC!|ERROR!)$/;

function drawnAlign(obj: RawCellObject): CellSnap['align'] {
  if (obj.ht != null && String(obj.ht) in ALIGN)
    return ALIGN[String(obj.ht) as unknown as keyof typeof ALIGN];
  // 16+ digits typed as an integer are held as text and drawn on the left.
  const longDigitText =
    typeof obj.v === 'string' &&
    obj.ct?.t !== 'n' &&
    /^-?\d{16,}$/.test(obj.v.trim().replace(/,/g, ''));
  // Google centres TRUE and FALSE.
  if (obj.ct?.fa !== '@' && (obj.ct?.t === 'b' || typeof obj.v === 'boolean'))
    return 'center';
  // Google centres an error, a formula's or typed (#DIV/0!), but a Plain text
  // cell keeps it on the left.
  if (
    obj.ct?.fa !== '@' &&
    obj.qp !== 1 &&
    ERROR_CODE.test(String(obj.v))
  )
    return 'center';
  const numeric =
    obj.ct?.fa !== '@' &&
    obj.qp !== 1 &&
    !longDigitText &&
    (obj.ct?.t === 'n' ||
      typeof obj.v === 'number' ||
      isRealNum(obj.v) ||
      isRealNum(obj.m));
  return numeric ? 'right' : 'left';
}

function extras(obj: RawCellObject): Pick<CellSnap, 'align' | 'numberFormat'> {
  const out: Pick<CellSnap, 'align' | 'numberFormat'> = {};
  // A cell that shows nothing has no alignment to see.
  const shows = [obj.v, obj.m, obj.f].some((x) => x != null && x !== '');
  if (shows || obj.ct?.s?.length) out.align = drawnAlign(obj);
  const fa = obj.ct?.fa;
  if (fa != null && fa !== '' && fa !== 'General')
    out.numberFormat = String(fa);
  return out;
}

export const VOLATILE = /\b(NOW|TODAY|RAND|RANDBETWEEN|RANDARRAY)\s*\(/i;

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
  const obj: RawCellObject = typeof raw === 'object' ? raw : { v: raw };
  const style = styleOf(obj);
  const more = extras(obj);
  const withStyle = (snap: CellSnap): CellSnap => ({
    ...snap,
    ...more,
    ...(style ? { style } : {}),
  });
  const formula = typeof obj.f === 'string' && obj.f !== '' ? obj.f : null;
  if (formula && VOLATILE.test(formula))
    return withStyle({ text: null, formula, value: null });
  const rich = obj.ct?.s?.map((part) => String(part.v ?? '')).join('');
  // Rich text typed in the editor (a link such as www.example.com) keeps its
  // text in ct.s and leaves v empty; the cell's value is that text, as the
  // formula engine reads it (cellAsFormulaValue) and as Google reports it.
  const value =
    obj.ct?.t === 'inlineStr' && formula == null && obj.v == null && rich
      ? scalar(rich)
      : scalar(obj.v);
  const useRich = rich != null && (obj.ct?.t === 'inlineStr' || obj.m == null);
  const shown = useRich ? rich : obj.m != null ? String(obj.m) : null;
  const text = shown ?? (value == null ? null : String(value));
  if (!text && formula == null && value == null && !style) return null;
  return withStyle({ text, formula, value });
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
    borders: (cfg.borderInfo ?? [])
      .flatMap(perSelection)
      .map((b) => stable(plain(b)))
      .sort(),
    formatRanges: (cfg.cellFormatRanges ?? [])
      .map(formatRangeItem)
      .filter(hasFormat)
      .map((f) => stable(plain(f)))
      .sort(),
    rules: (raw.luckysheet_conditionformat_save ?? []).map((r) =>
      stable(plain(r)),
    ),
    validations: keyed(
      raw.dataVerification,
      raw.dataVerificationDefs ?? [],
      validationItem,
    ),
    filter: raw.filter_select
      ? stable(
          plain({ range: plain(raw.filter_select), columns: raw.filter ?? {} }),
        )
      : null,
    hyperlinks: keyed(raw.hyperlink),
  };
}

export function snapshotOf(raws: RawSheet[], names?: string[]): Snapshot {
  return {
    tabs: [...raws]
      .sort((x, y) => (x.order ?? 0) - (y.order ?? 0))
      .map(tabSnap),
    ...(names ? { names } : {}),
  };
}
