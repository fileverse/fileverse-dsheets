import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

export async function richWorkbook(file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.getCell('A1').value = 'Item';
  data.getCell('B1').value = 'Cost';
  data.getRow(1).font = { bold: true };
  data.getCell('A2').value = 'Pen';
  data.getCell('B2').value = 2.5;
  data.getCell('A3').value = 'Book';
  data.getCell('B3').value = 12;
  data.getCell('B4').value = {
    formula: 'SUM(B2:B3)',
    result: 14.5,
  } as ExcelJS.CellFormulaValue;
  data.getCell('B4').numFmt = '#,##0.00';
  data.mergeCells('D1:E2');
  data.getCell('D1').value = 'Merged';
  const calc = wb.addWorksheet('Calc');
  calc.getCell('A1').value = {
    formula: 'Data!B4*2',
    result: 29,
  } as ExcelJS.CellFormulaValue;
  calc.getCell('A2').value = 0.25;
  calc.getCell('A2').numFmt = '0.00%';
  await wb.xlsx.writeFile(file);
}

export function writeCsv(file: string, rows: string[][]) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const quote = (v: string) =>
    /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  fs.writeFileSync(
    file,
    rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n',
  );
}
