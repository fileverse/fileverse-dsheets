/* eslint-disable @typescript-eslint/no-explicit-any */
import { Workbook } from 'exceljs';

/** What an exported XLSX holds, as plain values two exports can be compared by. */
export async function dumpXlsx(
  bytes: Uint8Array,
): Promise<{ sheets: Array<Record<string, any>>; names: unknown }> {
  const workbook = new Workbook();
  await workbook.xlsx.load(bytes as any);
  const sheets = workbook.worksheets.map((ws: any) => {
    const cells: Record<string, unknown> = {};
    ws.eachRow({ includeEmpty: true }, (row: any) =>
      row.eachCell({ includeEmpty: true }, (cell: any) => {
        const held = {
          value: cell.value ?? undefined,
          numFmt: cell.numFmt,
          font: cell.font,
          fill: cell.fill?.pattern === 'none' ? undefined : cell.fill,
          border:
            cell.border && Object.keys(cell.border).length
              ? cell.border
              : undefined,
          alignment: cell.alignment,
        };
        if (Object.values(held).some((v) => v !== undefined))
          cells[cell.address] = held;
      }),
    );
    return {
      name: ws.name,
      cells,
      merges: ws.model.merges,
      columns: (ws.columns ?? []).slice(0, 6).map((c: any) => c.width),
      rows: [1, 2, 3].map((i) => ws.getRow(i).height),
      validations: ws.dataValidations?.model,
      conditionalFormats: ws.conditionalFormattings,
      images: ws.getImages().map((image: any) => ({
        from: [image.range.tl.nativeCol, image.range.tl.nativeRow],
      })),
    };
  });
  return JSON.parse(
    JSON.stringify({ sheets, names: (workbook as any).definedNames.model }),
  );
}
