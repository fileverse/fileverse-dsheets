import {
  isSpacedPercentText,
  parseTypedPercent,
} from '../modules/percent-entry';
// Google reads plain text pasted into a sheet as tab-separated fields: it trims
// each field, unquotes a quoted one ("a ""b""" is a "b") and reads a leading
// apostrophe as "this is text" (the apostrophe is not kept).
// Multi-line fields are left alone; the paste path handles them separately.
export function cleanPastedText(raw: string): {
  value: string;
  quotePrefixed: boolean;
} {
  if (/[\r\n]/.test(raw)) return { value: raw, quotePrefixed: false };
  let value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/""/g, '"');
    return { value, quotePrefixed: false };
  }
  // A lone apostrophe is the text marker with no text: Google leaves it empty.
  if (value === "'") return { value: '', quotePrefixed: false };
  if (value.length > 1 && value.startsWith("'")) {
    return { value: value.slice(1), quotePrefixed: true };
  }
  return { value, quotePrefixed: false };
}

export type TypedPaste =
  | { kind: 'boolean'; v: boolean; m: string }
  | { kind: 'percent'; v: number; m: string; fa: string }
  | { kind: 'spaced-percent' };

/**
 * Pasted text is read as if it were typed: TRUE is a boolean, 50% a percentage,
 * and 50 % (a space before the sign) stays text. Anything else is left to the
 * ordinary paste path.
 */
export function readTypedPaste(text: string): TypedPaste | null {
  const upper = text.trim().toUpperCase();
  if (upper === 'TRUE') return { kind: 'boolean', v: true, m: 'TRUE' };
  if (upper === 'FALSE') return { kind: 'boolean', v: false, m: 'FALSE' };
  const percent = parseTypedPercent(text.trim());
  if (percent) return { kind: 'percent', ...percent };
  if (isSpacedPercentText(text)) return { kind: 'spaced-percent' };
  return null;
}

/**
 * One "=" formula is a single cell. Text with several fields (rows or tabs) is
 * a block: each field is read on its own, as Google does.
 */
export function isSingleFormulaPaste(text: string): boolean {
  return text.startsWith('=') && !/[\r\n\t]/.test(text);
}
