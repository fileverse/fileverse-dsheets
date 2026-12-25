import type { Axis } from '../parity/model';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// "Insert > Rows" and "Insert > Columns" entries in Google Sheets (en_GB):
// "Insert 1 row above", "Insert 3 rows above", "Insert 1 column left".
export const googleInsertLabel = (axis: Axis, count: number): RegExp =>
  new RegExp(
    axis === 'rows'
      ? `^\\s*Insert ${count} ${plural(count, 'row', 'rows')} above\\s*$`
      : `^\\s*Insert ${count} ${plural(count, 'column', 'columns')} left\\s*$`,
  );

const colNumber = (letters: string) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

const colLetters = (n: number): string =>
  n <= 0
    ? ''
    : colLetters(Math.floor((n - 1) / 26)) +
      String.fromCharCode(65 + ((n - 1) % 26));

// The element's text ends in its accelerator, as in "Row 43(D)".
const KEY = '\\s*(\\([A-Za-z]\\))?\\s*';

// The row delete entry of the header and cell menus. With several picks only
// "selected rows" will do: the other wordings mean the right-click dropped them.
export const googleRowDeleteEntry = (picks: number) =>
  picks > 1
    ? /^\s*Delete selected rows\s*$/
    : /^\s*Delete (row|rows \d+ - \d+)\s*$/;

// The row delete entry of the menu the delete shortcut opens. dSheet's words
// are the same.
export const shortcutRowDeleteEntry = /^\s*Delete rows? \d+( - \d+)?\s*$/;

// "Edit > Delete" entries: "Row 3", "Rows 2 - 4", "Column B", "Columns B - D".
export const googleDeleteLabel = (
  axis: Axis,
  at: string,
  count: number,
): RegExp => {
  const first = axis === 'rows' ? Number(at) : colNumber(at);
  const last = first + count - 1;
  const name = (n: number) => (axis === 'rows' ? String(n) : colLetters(n));
  const noun = axis === 'rows' ? 'Row' : 'Column';
  return new RegExp(
    count === 1
      ? `^\\s*${noun}\\s*${name(first)}${KEY}$`
      : `^\\s*${noun}s\\s*${name(first)}\\s*-\\s*${name(last)}${KEY}$`,
  );
};
