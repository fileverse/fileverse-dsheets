import ExcelJS from 'exceljs';

export async function makeWorkbook(file: string, rows: number, cols: number) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  for (let r = 1; r <= rows; r += 1) {
    const row: (number | { formula: string; result: number })[] = [];
    for (let c = 1; c <= cols; c += 1) {
      const n = r * 1000 + c;
      row.push(
        c % 10 === 0 ? { formula: `A${r}*2`, result: (r * 1000 + 1) * 2 } : n,
      );
    }
    ws.addRow(row);
  }
  await wb.xlsx.writeFile(file);
}
