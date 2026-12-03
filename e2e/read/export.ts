import ExcelJS from 'exceljs';
import { a1, colName } from './normalize';
import type { CellSnap, Snapshot, TabSnap } from './types';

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
        const value = scalarOf(formula ? cell.result : cell.value);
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
