// A crypto cell holds one value and shows another: a cell converted from fiat
// keeps the fiat amount in `v`, and a formula result keeps "24.00 ETH" as text.
// A file with a crypto number format needs the amount the cell shows.
import { parseCryptoShown } from '../../sheet-engine/formula-parser/helper/crypto-unit';
import type { Cell, Sheet } from '../../sheet-engine/core/types';

const asExported = <T extends Cell | null | undefined>(cell: T): T => {
  const shown = parseCryptoShown(cell?.m);
  if (!cell || !shown) return cell;
  const stored = Number(cell.v);
  // `v` that only rounds to the shown amount keeps its precision.
  const rounding = 0.5 * 10 ** -shown.decimals;
  const isStored = Math.abs(stored - shown.amount) <= rounding;
  const format = cell.ct?.fa?.includes(`"${shown.denomination}"`)
    ? cell.ct.fa
    : `${shown.decimals ? `0.${'0'.repeat(shown.decimals)}` : '0'} "${shown.denomination}"`;
  return {
    ...cell,
    v: isStored ? stored : shown.amount,
    ct: { fa: format, t: 'n' },
  };
};

/** A copy of the sheet for writing to a file; the one given is not changed. */
export const withShownCryptoAmounts = (sheet: Sheet): Sheet => ({
  ...sheet,
  data: sheet.data?.map((row) => row?.map(asExported)),
  celldata: sheet.celldata?.map((cell) => ({ ...cell, v: asExported(cell.v) })),
});
