export type SortDir = 'asc' | 'desc';

// Both products sort a range by the column the range starts in.
export function sortColumn(range: string): string {
  const m = /^([A-Z]+)\d+/.exec(range);
  if (!m)
    throw new Error(`A sort needs a range that starts in a cell: ${range}`);
  return m[1];
}

// "Data > Sort range" entry in Google Sheets (en_GB).
export const googleSortLabel = (range: string, dir: SortDir): RegExp =>
  new RegExp(
    `^\\s*Sort range by column ${sortColumn(range)} \\(${
      dir === 'asc' ? 'A to Z' : 'Z to A'
    }\\)\\s*$`,
  );
