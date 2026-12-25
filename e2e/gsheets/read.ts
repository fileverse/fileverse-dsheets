import type { CellData, GridSheet } from './api';
import { a1 } from '../read/normalize';
import type { CellSnap, Snapshot, TabSnap } from '../read/types';

const ERRORS: Record<string, string> = {
  ERROR: '#ERROR!',
  NULL_VALUE: '#NULL!',
  DIVIDE_BY_ZERO: '#DIV/0!',
  VALUE: '#VALUE!',
  REF: '#REF!',
  NAME: '#NAME?',
  NUM: '#NUM!',
  N_A: '#N/A',
  LOADING: 'Loading...',
};

const errorCode = (type: string | undefined) =>
  type ? (ERRORS[type] ?? `#${type}`) : ERRORS.ERROR;

const ALIGN = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' } as const;

function valueOf(c: CellData): CellSnap['value'] {
  const e = c.effectiveValue;
  if (!e) return null;
  if (e.errorValue) return errorCode(e.errorValue.type);
  if (e.numberValue !== undefined) return e.numberValue;
  if (e.boolValue !== undefined) return e.boolValue;
  if (e.stringValue !== undefined && e.stringValue !== '') return e.stringValue;
  return null;
}

// A cell with no text, formula or value gives no entry: Google reports
// formatting for almost every cell, and an empty string is the same as unset.
export function cellFromGoogle(c: CellData): CellSnap | null {
  const value = valueOf(c);
  const formula = c.userEnteredValue?.formulaValue || null;
  const shown =
    c.formattedValue ??
    (c.effectiveValue?.errorValue
      ? errorCode(c.effectiveValue.errorValue.type)
      : null);
  const text = shown === '' ? null : shown;
  if (text == null && formula == null && value == null) return null;
  const snap: CellSnap = { text, formula, value };
  const format = c.effectiveFormat?.numberFormat;
  // Plain text comes with no pattern; "@" is how a sheet writes it.
  // A formula that returns a date comes with a type and no pattern: it is drawn
  // with the locale's default, and the sheet is always en_GB.
  const pattern =
    format?.pattern ||
    (format?.type === 'TEXT'
      ? '@'
      : format?.type === 'DATE'
        ? 'dd/mm/yyyy'
        : '');
  if (pattern) snap.numberFormat = pattern;
  const align =
    ALIGN[c.effectiveFormat?.horizontalAlignment as keyof typeof ALIGN];
  if (align) snap.align = align;
  return snap;
}

function tabFromGrid(sheet: GridSheet): TabSnap {
  const cells: Record<string, CellSnap> = {};
  for (const range of sheet.data ?? []) {
    const r0 = range.startRow ?? 0;
    const c0 = range.startColumn ?? 0;
    (range.rowData ?? []).forEach((row, i) =>
      (row.values ?? []).forEach((cell, j) => {
        const snap = cellFromGoogle(cell);
        if (snap) cells[a1(r0 + i, c0 + j)] = snap;
      }),
    );
  }
  return {
    name: sheet.properties.title,
    hidden: false,
    cells,
    merges: [],
    hiddenRows: [],
    hiddenCols: [],
    rowHeights: {},
    colWidths: {},
    frozen: null,
  };
}

export const snapshotFromGrid = (sheets: GridSheet[]): Snapshot => ({
  tabs: sheets.map(tabFromGrid),
});
