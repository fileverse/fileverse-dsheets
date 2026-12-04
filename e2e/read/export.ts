import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { VOLATILE, a1, colName, snapshotOf } from './normalize';
import type { CellSnap, RawSheet, Snapshot, TabSnap } from './types';

const scalarOf = (v: unknown): CellSnap['value'] => {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && 'richText' in v)
    return (v as { richText: { text: string }[] }).richText
      .map((p) => p.text)
      .join('');
  if (typeof v === 'object' && 'error' in v)
    return String((v as { error: unknown }).error);
  return String(v);
};

export async function readXlsx(file: string): Promise<Snapshot> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const tabs: TabSnap[] = [];
  wb.eachSheet((ws) => {
    const cells: Record<string, CellSnap> = {};
    const hiddenRows: number[] = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      if (row.hidden) hiddenRows.push(r);
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const formula = cell.formula ? `=${cell.formula}` : null;
        const volatile = !!formula && VOLATILE.test(formula);
        const value = volatile
          ? null
          : scalarOf(formula ? cell.result : cell.value);
        const fa =
          cell.numFmt && cell.numFmt !== 'General' ? cell.numFmt : null;
        if (formula == null && value == null && !fa) return;
        cells[a1(r - 1, c - 1)] = {
          text: value == null ? null : String(value),
          formula,
          value,
          ...(fa ? { style: JSON.stringify({ fa }) } : {}),
        };
      });
    });
    const hiddenCols: string[] = [];
    (ws.columns ?? []).forEach((col, i) => {
      if (col.hidden) hiddenCols.push(colName(i));
    });
    tabs.push({
      name: ws.name,
      hidden: ws.state !== 'visible',
      cells,
      merges: [...(ws.model.merges ?? [])].sort(),
      hiddenRows,
      hiddenCols,
      rowHeights: {},
      colWidths: {},
      frozen: null,
    });
  });
  return { tabs };
}

const cellCount = (s: Snapshot) =>
  s.tabs.reduce(
    (n, t) =>
      n +
      Object.values(t.cells).filter(
        (c) => c.text != null || c.formula != null || c.value != null,
      ).length,
    0,
  );

export function exportProblem(after: Snapshot, exported: Snapshot | null) {
  if (!exported) return 'no exported file';
  if (cellCount(after) > 0 && cellCount(exported) === 0)
    return 'the exported file has no cells';
  return undefined;
}

export type ExportKind = 'xlsx' | 'csv' | 'json';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const emptyTab = (name: string, cells: Record<string, CellSnap>): TabSnap => ({
  name,
  hidden: false,
  cells,
  merges: [],
  hiddenRows: [],
  hiddenCols: [],
  rowHeights: {},
  colWidths: {},
  frozen: null,
});

export function readCsv(file: string): Snapshot {
  const cells: Record<string, CellSnap> = {};
  parseCsv(fs.readFileSync(file, 'utf8')).forEach((row, r) =>
    row.forEach((v, c) => {
      if (v !== '') cells[a1(r, c)] = { text: v, formula: null, value: v };
    }),
  );
  return { tabs: [emptyTab('csv', cells)] };
}

export function readJson(file: string): Snapshot {
  const sheets = JSON.parse(
    fs.readFileSync(file, 'utf8'),
  ) as Partial<RawSheet>[];
  return snapshotOf(
    sheets.map((s) => ({
      name: s.name ?? '',
      order: s.order ?? 0,
      hide: s.hide ?? 0,
      data: null,
      celldata: s.celldata ?? null,
      config: s.config ?? {},
      frozen: s.frozen ?? null,
      filter: s.filter ?? null,
      filter_select: s.filter_select ?? null,
      luckysheet_conditionformat_save: s.luckysheet_conditionformat_save ?? [],
      dataVerification: s.dataVerification ?? null,
      dataVerificationDefs: s.dataVerificationDefs ?? [],
      hyperlink: s.hyperlink ?? null,
    })),
  );
}

export const readExport = async (
  kind: ExportKind,
  file: string,
): Promise<Snapshot> =>
  kind === 'xlsx'
    ? readXlsx(file)
    : kind === 'csv'
      ? readCsv(file)
      : readJson(file);
