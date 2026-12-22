import _ from 'lodash';
import { parseCryptoShown } from '../../formula-parser/helper/crypto-unit';
import type { Cell } from '../types';
import { error, isNumericCellType, valueIsError } from './validation';

/**
 * Formula handling shared by the main thread and the formula worker, so a
 * result does not depend on which of them computed it. Nothing here may use
 * the DOM, the engine context or React.
 */

export const CIRCULAR_REF_ERROR = '#CIRC!';

/** Matches a defined name in formula text as a whole word, in any case. */
export function definedNamePattern(name: string): RegExp {
  return new RegExp(
    `(^|[^A-Za-z0-9_.])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_.])`,
    'i',
  );
}

/**
 * A cell's shown text. A formula's result handed on within a recalculation
 * pass has no `m` yet: its value is the text.
 */
const shownText = (cell: Cell | null | undefined): unknown =>
  cell?.m ?? (cell?.f ? cell.v : undefined);

/**
 * What a formula reads from a single-cell reference: null for a blank cell,
 * as in Google Sheets, so ISBLANK is TRUE and each operator coerces it by
 * context. Blank means no value and no rich text: a cell with no formula and
 * no `v`, or a formula whose result is blank (a live engine holds that as no
 * `v`, a reopened one as `v: null`; both read the same). A formula that
 * returned "" is not blank. The main thread and the formula worker both read
 * cells through this.
 */
export function cellReadByFormula(cell: Cell | null | undefined): unknown {
  if (!cell) return null;
  // Rich text typed in the editor has no `v`; its text is in `ct.s`.
  if (cell.ct?.t === 'inlineStr' && Array.isArray(cell.ct.s)) {
    return cellAsFormulaValue(cell);
  }
  if (cell.v == null) return null;
  if (cell.v === '' && !cell.f) return null;
  return cellAsFormulaValue(cell);
}

/** The value a formula reads from a cell. */
export function cellAsFormulaValue(cell: Cell | null | undefined): unknown {
  // Inline rich-text cells (e.g. hyperlinked text) keep their display text in
  // `ct.s` segments; `v` is not reliably a plain string. Return the joined
  // segment text so text predicates like ISTEXT see a real string.
  if (cell?.ct?.t === 'inlineStr' && Array.isArray(cell.ct.s)) {
    return (cell.ct.s as { v?: string }[]).map((s) => s?.v ?? '').join('');
  }

  const rawV = cell?.v;
  const normalizedV =
    typeof rawV === 'string' ? rawV.trim().replace(/,/g, '') : rawV;
  const isLongIntegerString =
    typeof normalizedV === 'string' && /^-?\d{16,}$/.test(normalizedV);
  const isDecimalString =
    typeof normalizedV === 'string' && /^-?\d+\.\d+$/.test(normalizedV);
  // Keep 16+ digit integer literals as strings to avoid IEEE-754 rounding
  // when formulas like XLOOKUP/VLOOKUP return source values.
  if (isLongIntegerString) {
    return normalizedV;
  }
  // Decimal literals are treated as numbers for formula math.
  if (isDecimalString) {
    return Number(normalizedV);
  }

  // FLV crypto denomination --START--
  const crypto = parseCryptoShown(shownText(cell));
  if (crypto) {
    return crypto.amount;
  }
  // FLV crypto denomination --END--
  if (isNumericCellType(cell as Cell) && !String(cell?.m).includes('%')) {
    // A missing value is not 0: Number(null) would read a blank as 0.
    if (cell?.v == null) return cell?.v;
    const n = Number(cell?.v);
    return Number.isNaN(n) ? cell?.v : n;
  }
  return String(cell?.m).includes('%') ? cell?.m : cell?.v;
}

/**
 * The crypto unit and decimals a cell shows ("9.00 ETH" is ETH with 2), or
 * null when it shows no amount. A formula that reads a single cell takes its
 * result's unit from this, as a range does from its cells. A formula's own
 * result asks for no decimals: it already shows only the ones it needs.
 */
export function cryptoUnitOfCell(
  cell: Cell | null | undefined,
): { cryptoDenomination: string; cryptoDecimal: number } | null {
  const shown = parseCryptoShown(shownText(cell));
  return shown
    ? {
        cryptoDenomination: shown.denomination,
        cryptoDecimal: cell?.f ? 0 : shown.decimals,
      }
    : null;
}

/**
 * Stores a formula's "24.00 ETH" as the number 24 that shows that text, so it
 * sorts and adds as a number. Returns false for any other cell.
 */
export function storeCryptoResult(cell: Cell | null | undefined): boolean {
  if (!cell?.f || cell.qp === 1) return false;
  const shown = parseCryptoShown(cell.v);
  if (!shown) return false;
  cell.m = String(cell.v);
  cell.v = shown.amount;
  // Fill writes a text result with the text format "@"; it is a number now.
  const fa = cell.ct?.fa;
  cell.ct = { ...cell.ct, fa: fa && fa !== '@' ? fa : 'General', t: 'n' };
  return true;
}

/**
 * A range's values as a formula reads them, and the crypto denomination its
 * cells share: '' when they have none, 'Error' when they mix two.
 */
export function readRangeForFormula(
  readCell: (row: number, col: number) => Cell | null | undefined,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number,
): {
  fragment: unknown[][];
  cryptoDenomination: string;
  cryptoDecimal: number;
} {
  const fragment: unknown[][] = [];
  let cryptoDenomination = '';
  let cryptoDecimal = 0;

  for (let row = startRow; row <= endRow; row += 1) {
    const colFragment: unknown[] = [];
    for (let col = startCol; col <= endCol; col += 1) {
      const cell = readCell(row, col);
      const unit = cryptoUnitOfCell(cell);
      if (unit && cryptoDenomination !== 'Error') {
        if (
          cryptoDenomination !== '' &&
          cryptoDenomination !== unit.cryptoDenomination
        ) {
          cryptoDenomination = 'Error';
          cryptoDecimal = 0;
        } else {
          cryptoDenomination = unit.cryptoDenomination;
          cryptoDecimal = Math.max(cryptoDecimal, unit.cryptoDecimal);
        }
      }
      colFragment.push(cellAsFormulaValue(cell));
    }
    fragment.push(colFragment);
  }

  return { fragment, cryptoDenomination, cryptoDecimal };
}

export function checkBracketNum(fp: string) {
  const bra_l = fp.match(/\(/g);
  const bra_r = fp.match(/\)/g);
  const bra_tl_txt = fp.match(/(['"])(?:(?!\1).)*?\1/g);
  const bra_tr_txt = fp.match(/(['"])(?:(?!\1).)*?\1/g);

  let bra_l_len = 0;
  let bra_r_len = 0;
  if (!_.isNil(bra_l)) {
    bra_l_len += bra_l.length;
  }
  if (!_.isNil(bra_r)) {
    bra_r_len += bra_r.length;
  }

  let bra_tl_len = 0;
  let bra_tr_len = 0;
  if (!_.isNil(bra_tl_txt)) {
    for (let i = 0; i < bra_tl_txt.length; i += 1) {
      const bra_tl = bra_tl_txt[i].match(/\(/g);
      if (!_.isNil(bra_tl)) {
        bra_tl_len += bra_tl.length;
      }
    }
  }
  if (!_.isNil(bra_tr_txt)) {
    for (let i = 0; i < bra_tr_txt.length; i += 1) {
      const bra_tr = bra_tr_txt[i].match(/\)/g);
      if (!_.isNil(bra_tr)) {
        bra_tr_len += bra_tr.length;
      }
    }
  }

  bra_l_len -= bra_tl_len;
  bra_r_len -= bra_tr_len;

  if (bra_l_len !== bra_r_len) {
    return false;
  }

  return true;
}

export function replaceDotsInFunctionName(str: string) {
  if (!str.startsWith('=')) return str;
  const openParenIndex = str.indexOf('(');
  if (openParenIndex === -1) return str; // no "(" → leave unchanged
  const fnName = str.substring(1, openParenIndex);
  const fixedFnName = fnName.replace(/\./g, '_');
  return `=${fixedFnName}${str.substring(openParenIndex)}`;
}

export function normalizeDateArithmeticForParser(expr: string): string {
  if (!expr) return expr;
  // Formula parser treats JS Date with "+" as string coercion in some paths.
  // Normalize ONLY date-arithmetic cases to numeric serial arithmetic.
  const base1904 = new Date(1900, 2, 1, 0, 0, 0);
  const toExcelSerial = (date: Date) => {
    let epoch = Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
    );
    const dnthreshUtc = Date.UTC(1899, 11, 31, 0, 0, 0);
    if (date >= base1904) epoch += 24 * 60 * 60 * 1000;
    return (epoch - dnthreshUtc) / (24 * 60 * 60 * 1000);
  };
  const now = new Date();
  const todaySerial = toExcelSerial(
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0),
  );
  const nowSerial = toExcelSerial(now);

  return expr
    .replace(
      /\b(TODAY|NOW)\(\)\s*([+-])\s*(\d+(?:\.\d+)?)/gi,
      (_m, fn, op, num) =>
        `${String(fn).toUpperCase() === 'NOW' ? nowSerial : todaySerial} ${op} ${num}`,
    )
    .replace(
      /(\d+(?:\.\d+)?)\s*([+-])\s*\b(TODAY|NOW)\(\)/gi,
      (_m, num, op, fn) =>
        `${num} ${op} ${String(fn).toUpperCase() === 'NOW' ? nowSerial : todaySerial}`,
    );
}

/**
 * Formula text as the parser gets it: dotted function names renamed, a
 * missing closing bracket added. `early` is the result when the text holds
 * `#REF!`, which is not parsed.
 */
export function prepareFormulaText(txt: string): {
  early: string | null;
  text: string;
} {
  let text = txt;
  if (
    text?.toUpperCase().includes('NETWORKDAYS.INTL') ||
    text?.toUpperCase().includes('WORKDAY.INTL')
  ) {
    text = replaceDotsInFunctionName(text);
  }
  if (text.indexOf(error.r) > -1) return { early: error.r, text };
  if (!checkBracketNum(text)) text += ')';
  return { early: null, text };
}

/** A number, or text that reads as one: what a crypto unit can follow. */
const isAmount = (result: unknown): boolean =>
  (typeof result === 'number' ||
    (typeof result === 'string' && result.trim() !== '')) &&
  Number.isFinite(Number(result));

/** A result is read back from its text, so this is the precision it keeps. */
const CRYPTO_RESULT_DECIMALS = 8;

/** The amount with the decimals it needs: at least `decimals`, at most 8. */
const cryptoAmountText = (amount: number, decimals: number): string => {
  const text = amount.toFixed(Math.max(decimals, CRYPTO_RESULT_DECIMALS));
  const point = text.indexOf('.');
  let end = text.length;
  while (end > point + 1 + decimals && text[end - 1] === '0') end -= 1;
  return text.slice(0, text[end - 1] === '.' ? end - 1 : end);
};

/** The parser's text for an unknown function or name, which Google shows as `#NAME?`. */
const NAME_ERROR_MESSAGE = 'Wrong function name or parameter';

/**
 * The error code a cell shows for the parser's error, as Google Sheets writes
 * it: `#DIV/0!`, `#N/A`, `#NAME?`, `#NUM!`, `#REF!`, `#VALUE!`, `#NULL!`.
 * A circular reference stays `#CIRC!`. Anything else, such as a formula that
 * does not parse, is `#ERROR!`.
 */
export function formulaErrorCode(formulaError: unknown): string {
  const text = String(formulaError);
  if (valueIsError(text)) return text;
  if (text === NAME_ERROR_MESSAGE) return error.n;
  return error.er;
}

/**
 * The value a formula shows from the parser's error and result: a date as
 * text, a crypto denomination appended, and an error as its Google Sheets code
 * (see `formulaErrorCode`).
 */
export function formulaOutput<T>(
  formulaError: unknown,
  parsedResult: T,
  crypto: { denomination?: string; decimals?: number },
): { value: T | string; isError: boolean; shown: T | string } {
  let result: T | string = parsedResult;
  // https://stackoverflow.com/a/643827/8200626
  // https://github.com/ruilisi/fortune-sheet/issues/551
  if (Object.prototype.toString.call(result) === '[object Date]') {
    result = String(result);
  }
  let shown: T | string = result;
  if (crypto.denomination && isAmount(result)) {
    shown = `${cryptoAmountText(Number(result), crypto.decimals ?? 0)} ${crypto.denomination}`;
  }
  const isError = !_.isNil(formulaError);
  const value = !isError ? shown : formulaErrorCode(formulaError);
  return { value, isError, shown };
}
