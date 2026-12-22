import { describe, expect, it } from 'vitest';
import { cleanPastedText, isSingleFormulaPaste } from './paste-text-clean';

// Parity with Google Sheets: docs/parity run 047, entry.empty.retype-over-other-type
// (TEC-3505, N5): a pasted lone apostrophe leaves the cell empty.
describe('cleanPastedText', () => {
  it('a lone apostrophe is empty text, not a quote-prefixed cell', () => {
    expect(cleanPastedText("'")).toEqual({ value: '', quotePrefixed: false });
    expect(cleanPastedText(" ' ")).toEqual({ value: '', quotePrefixed: false });
  });

  it.each([
    ["'007", '007', true],
    ["'x", 'x', true],
    ['"a ""b"""', 'a "b"', false],
    ['  plain  ', 'plain', false],
  ])('%j is %j', (raw, value, quotePrefixed) => {
    expect(cleanPastedText(raw)).toEqual({ value, quotePrefixed });
  });
});

// TEC-3505, N1: a block of rows that starts with "=" is not one formula.
describe('isSingleFormulaPaste', () => {
  it.each([
    ['=1+1', true],
    ['=SUM(A1:A3)', true],
    ['=1/0\n=NA()\nx', false],
    ['=1\r\n2', false],
    ['=1\t=2', false],
    ['x\n=1', false],
    ['plain', false],
  ])('%j is %s', (text, expected) => {
    expect(isSingleFormulaPaste(text)).toBe(expected);
  });
});
