import type { CellSnap, Snapshot, TabSnap } from '../read/types';

// Rules, one per case the suite knows about. A rule is a representation fix:
// the same thing read two ways. Never add one to make a real difference vanish.

// Pieces of a formula that are text and must not be touched.
const QUOTED = /("(?:[^"]|"")*"|'(?:[^']|'')*')/;

export function normalizeFormula(formula: string | null): string | null {
  if (formula == null || formula === '') return null;
  return formula
    .split(QUOTED)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/;/g, ',')
            .replace(
              /([A-Za-z_][A-Za-z0-9_.]*)\(/g,
              (_, name: string) => `${name.toUpperCase()}(`,
            ),
    )
    .join('');
}

export const normalizeError = (s: string): string =>
  /^#N\/A!?$/.test(s) ? '#N/A' : s;

const normalizeText = (t: string | null): string | null =>
  t == null || t === '' ? null : normalizeError(t.replace(/\r\n/g, '\n'));

const normalizeValue = (v: CellSnap['value']): CellSnap['value'] =>
  v == null || v === '' ? null : typeof v === 'string' ? normalizeError(v) : v; // numbers are kept exactly: no rounding

// In a date format MM and mm both mean the month. A format is a date when it
// has a day or year letter outside quoted and bracketed text.
const normalizeNumberFormat = (f: string): string =>
  /[dy]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]/g, '')) ? f.replace(/M/g, 'm') : f;

export function normalizeCell(cell: CellSnap): CellSnap | null {
  const text = normalizeText(cell.text);
  const formula = normalizeFormula(cell.formula);
  // dSheet keeps a multi-line entry as rich text: it has the text and no value.
  const value = normalizeValue(
    cell.value ?? (formula == null && text?.includes('\n') ? text : null),
  );
  // A cell with nothing to show is the same as no cell, whatever else it holds.
  if (text == null && formula == null && value == null) return null;
  const out: CellSnap = { text, formula, value };
  if (cell.align) out.align = cell.align;
  if (cell.numberFormat && !/^general$/i.test(cell.numberFormat))
    out.numberFormat = normalizeNumberFormat(cell.numberFormat);
  if (cell.style) out.style = cell.style;
  return out;
}

function normalizeTab(tab: TabSnap): TabSnap {
  const cells: Record<string, CellSnap> = {};
  for (const [ref, cell] of Object.entries(tab.cells)) {
    const n = normalizeCell(cell);
    if (n) cells[ref] = n;
  }
  return { ...tab, cells };
}

export const normalizeForParity = (snap: Snapshot): Snapshot => ({
  ...snap,
  tabs: snap.tabs.map(normalizeTab),
});
